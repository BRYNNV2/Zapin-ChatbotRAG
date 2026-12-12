import re
import os
import time
import requests
from typing import List, Dict, Any, Optional, Tuple
from app.core.config import settings
from app.core.prompts import (
    ZAPIN_SYSTEM_PERSONA,
    RAG_GENERATION_PROMPT,
    BASELINE_NO_RAG_PROMPT,
    QUERY_ROUTER_PROMPT,
    QUERY_REWRITE_PROMPT,
)
from app.services.embedding_service import embedding_service
from app.services.vector_store import vector_store

class RAGService:
    """Service orkestrator utama Retrieval-Augmented Generation (RAG) Budaya Zapin."""

    def __init__(self):
        self._api_key = ""
        self._gemini_configured = False
        self._last_llm_model = settings.GEMINI_MODEL
        self._check_llm_config()

    def _check_llm_config(self):
        """Memeriksa apakah API Key Gemini tersedia dari file .env / settings."""
        from dotenv import load_dotenv
        env_path = settings.BASE_DIR / ".env"
        if env_path.exists():
            load_dotenv(env_path, override=True)

        api_key = (os.getenv("GEMINI_API_KEY", "") or settings.GEMINI_API_KEY or "").strip()
        if api_key:
            self._api_key = api_key
            self._gemini_configured = True
            print("[RAGService] Google Gemini API key terdeteksi.")
        else:
            self._api_key = ""
            self._gemini_configured = False

    def retrieve_context(self, query: str, top_k: int = None, threshold: float = None) -> List[Dict[str, Any]]:
        """Tahap 1: Dense Semantic Retrieval menggunakan Sentence-BERT."""
        query_vector = embedding_service.encode_query(query)
        retrieved_chunks = vector_store.similarity_search(query_vector, top_k=top_k, threshold=threshold)
        return retrieved_chunks

    def _format_context_for_prompt(self, chunks: List[Dict[str, Any]]) -> Tuple[str, List[Dict[str, Any]]]:
        """Menyusun potongan konteks menjadi format bernomor [1], [2] untuk diinjeksikan ke prompt LLM."""
        context_lines = []
        source_references = []

        for idx, chunk in enumerate(chunks):
            citation_num = idx + 1
            doc_name = chunk.get("document_name", "Dokumen Zapin")
            page = chunk.get("page_number", 1)
            validator = chunk.get("validator_name", settings.DEFAULT_VALIDATOR)
            category = chunk.get("cultural_category", "Budaya Zapin")
            score = chunk.get("similarity_score", 0.0)
            text = chunk.get("text", "").strip()

            context_lines.append(
                f"[{citation_num}] Sumber: {doc_name} (Halaman {page}) | Validator: {validator} | Kategori: {category}\n"
                f"Kutipan: \"{text}\"\n"
            )

            source_references.append({
                "citation_id": citation_num,
                "document_name": doc_name,
                "page_number": page,
                "validator_name": validator,
                "cultural_category": category,
                "similarity_score": score,
                "snippet": text[:250] + "..." if len(text) > 250 else text,
                "full_text": text
            })

        return "\n".join(context_lines), source_references

    @staticmethod
    def _extract_candidate_text(candidate: Dict[str, Any]) -> str:
        """Menggabungkan seluruh parts teks valid dari candidate Gemini dan mengabaikan part thought."""
        parts = candidate.get("content", {}).get("parts", []) or []
        text_chunks = [
            p.get("text", "")
            for p in parts
            if not p.get("thought") and p.get("text")
        ]
        return "".join(text_chunks).strip()

    def _call_gemini_contents(
        self,
        model_name: str,
        contents: List[Dict[str, Any]],
        timeout: int = 30,
        max_output_tokens: int = 4096,
        temperature: float = 0.3
    ) -> requests.Response:
        """Mengirim payload contents ke endpoint generateContent Gemini."""
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
        return requests.post(
            url,
            headers={
                "Content-Type": "application/json",
                "x-goog-api-key": self._api_key
            },
            json={
                "contents": contents,
                "generationConfig": {
                    "maxOutputTokens": max_output_tokens,
                    "temperature": temperature
                }
            },
            timeout=timeout
        )

    def _generate_with_gemini(
        self,
        prompt: str,
        max_output_tokens: int = 4096,
        temperature: float = 0.3,
        timeout: int = 30,
        allow_continuation: bool = True,
        preferred_models: Optional[List[str]] = None
    ) -> str:
        """Memanggil Google Gemini REST API dengan timeout memadai, multi-part extraction, dan auto-continuation."""
        raw_candidates = preferred_models or [
            settings.GEMINI_MODEL,
            "gemini-3.6-flash",
            "gemini-3.5-flash-lite",
            "gemini-flash-lite-latest",
            "gemini-3.8-flash",
            "gemini-flash-latest"
        ]
        models_to_try = list(dict.fromkeys([m for m in raw_candidates if m]))

        last_error = None
        for model_name in models_to_try:
            try:
                initial_contents = [{"role": "user", "parts": [{"text": prompt}]}]
                resp = self._call_gemini_contents(
                    model_name,
                    initial_contents,
                    timeout=timeout,
                    max_output_tokens=max_output_tokens,
                    temperature=temperature
                )
                if resp.status_code == 200:
                    data = resp.json()
                    candidates = data.get("candidates") or []
                    if candidates:
                        cand = candidates[0]
                        parts = cand.get("content", {}).get("parts", []) or []
                        finish_reason = cand.get("finishReason", "")
                        full_text = self._extract_candidate_text(cand)
                        if full_text:
                            print(
                                f"[RAGService] Model {model_name} finishReason={finish_reason} "
                                f"parts={len(parts)} chars={len(full_text)}"
                            )
                            if allow_continuation and finish_reason == "MAX_TOKENS":
                                cont_contents = [
                                    {"role": "user", "parts": [{"text": prompt}]},
                                    {"role": "model", "parts": [{"text": full_text}]},
                                    {
                                        "role": "user",
                                        "parts": [
                                            {
                                                "text": (
                                                    "Lanjutkan tepat dari akhir jawaban Anda sebelumnya "
                                                    "hingga selesai, tanpa mengulang kalimat yang sudah ditulis."
                                                )
                                            }
                                        ]
                                    }
                                ]
                                try:
                                    cont_resp = self._call_gemini_contents(
                                        model_name,
                                        cont_contents,
                                        timeout=timeout,
                                        max_output_tokens=max_output_tokens,
                                        temperature=temperature
                                    )
                                    if cont_resp.status_code == 200:
                                        cont_cands = cont_resp.json().get("candidates") or []
                                        if cont_cands:
                                            cont_text = self._extract_candidate_text(cont_cands[0])
                                            if cont_text:
                                                sep = "" if (full_text[-1].isspace() or cont_text[0] in ".,;:!?)]") else " "
                                                full_text = f"{full_text}{sep}{cont_text}".strip()
                                except Exception as cont_e:
                                    print(f"[RAGService] Peringatan auto-continuation {model_name}: {cont_e}")

                            self._last_llm_model = model_name
                            return full_text
                    last_error = RuntimeError(f"Model {model_name} mengembalikan respons kosong.")
                    print(f"[RAGService] {last_error} Pindah ke model berikutnya...")
                else:
                    last_error = RuntimeError(f"HTTP {resp.status_code}")
                    print(f"[RAGService] Model {model_name} gagal (HTTP {resp.status_code}), pindah ke model berikutnya...")
            except Exception as e:
                last_error = e
                print(f"[RAGService] Model {model_name} gagal ({e}), pindah ke model berikutnya...")
                continue

        raise last_error or RuntimeError("Gagal menghasilkan konten dengan model Gemini yang tersedia.")

    def _generate_local_fallback(self, query: str, chunks: List[Dict[str, Any]], lang: str = "id") -> str:
        """Fallback cerdas jika API Gemini sedang sibuk atau API Key belum diisi."""
        if not chunks:
            if lang == "en":
                return "Based on our current expert-validated Zapin cultural knowledge base, information regarding that question is not yet recorded in our verified documents."
            return "Berdasarkan pangkalan data pengetahuan budaya Zapin yang telah divalidasi pakar saat ini, informasi mengenai pertanyaan tersebut belum tercatat dalam dokumen terverifikasi kami."

        best_chunk = chunks[0]
        if lang == "en":
            summary = (
                f"Based on expert-validated Zapin cultural studies [{best_chunk.get('validator_name', 'Zapin Cultural Expert')}], "
                f"the relevant excerpts for your question are as follows:\n\n"
            )
        else:
            summary = (
                f"Berdasarkan kajian budaya Zapin tervalidasi oleh pakar [{best_chunk.get('validator_name', 'Pakar Budaya Zapin')}], "
                f"informasi mengenai pertanyaan Anda dapat dirujuk sebagai berikut:\n\n"
            )

        for i, c in enumerate(chunks[:3]):
            summary += f"- {c['text'].strip()} [{i+1}]\n\n"

        if lang == "en":
            summary += "*(Note: Add a Google Gemini API Key in `.env` for full dynamic multilingual LLM synthesis.)* "
        else:
            summary += "*(Catatan: Anda dapat memasukkan Google Gemini API Key pada file `.env` untuk sintesis gaya bahasa LLM yang sepenuhnya dinamis).* "
        return summary

    @staticmethod
    def _parse_router_output(raw_text: str) -> Tuple[str, str]:
        """Mem-parsing output Gemini Query Router secara fail-closed (CHITCHAT vs OUT_OF_DOMAIN)."""
        cleaned = (raw_text or "").strip()
        if not cleaned:
            return ("OUT_OF_DOMAIN", "")

        lines = cleaned.splitlines()
        lines[0] = re.sub(r'^[*`#\s]+', '', lines[0])
        normalized = "\n".join(lines).strip()

        match = re.match(
            r'^CHITCHAT(?:[*`]*\s*[:|\-]\s*[*`]*|\s*[*`]*\n+|\s*[*`]*$)(.*)$',
            normalized,
            flags=re.IGNORECASE | re.DOTALL
        )
        if not match:
            return ("OUT_OF_DOMAIN", "")

        reply_text = match.group(1).strip().strip('"\'').strip()
        if len(reply_text) > 700:
            return ("OUT_OF_DOMAIN", "")

        return ("CHITCHAT", reply_text)

    def _route_unmatched_query_with_gemini(self, query: str, lang: str = "id") -> Optional[str]:
        """Tahap 3 Hybrid Query Router: mengklasifikasikan kueri singkat yang tidak cocok korpus sebagai CHITCHAT atau OUT_OF_DOMAIN."""
        if not self._gemini_configured:
            return None
        if not query or len(query) > 120 or len(query.split()) > 15:
            return None

        if lang == "en":
            target_language = "natural, polite English"
        elif lang == "ms":
            target_language = "Bahasa Melayu Riau yang santun"
        else:
            target_language = "Bahasa Indonesia yang ramah dan santun"

        router_prompt = QUERY_ROUTER_PROMPT.format(
            target_language=target_language,
            query=query
        )
        preferred_models = [
            settings.GEMINI_MODEL,
            "gemini-3.5-flash-lite",
            "gemini-flash-lite-latest",
            "gemini-3.6-flash",
            "gemini-flash-latest"
        ]

        try:
            raw = self._generate_with_gemini(
                router_prompt,
                max_output_tokens=1536,
                temperature=0.1,
                timeout=10,
                allow_continuation=False,
                preferred_models=preferred_models
            )
            label, reply = self._parse_router_output(raw)
            if label == "CHITCHAT":
                return reply if reply else self._generate_conversational_response(query, intent="greeting", lang=lang)
            print(f"[RAGService] Hybrid Query Router -> OUT_OF_DOMAIN untuk kueri: {query!r}")
            return None
        except Exception as e:
            print(f"[RAGService] Peringatan Hybrid Query Router (fail closed): {e}")
            return None

    _NYA_EXCLUDED_WORDS = {
        "tanya", "bertanya", "menanya", "punya", "mempunyai", "hanya", "dunia",
        "banyak", "ternyata", "biasanya", "umumnya", "awalnya", "akhirnya", "misalnya"
    }

    @staticmethod
    def _format_history_lines(
        history: Optional[List[Dict[str, str]]],
        max_messages: int = 6,
        max_chars: int = 320
    ) -> str:
        """Memformat riwayat percakapan terakhir menjadi teks ringkas untuk konteks lanjutan."""
        if not history:
            return ""
        lines = []
        for item in history[-max_messages:]:
            if not isinstance(item, dict):
                continue
            sender = str(item.get("sender", "")).strip().lower()
            text = re.sub(r'\s+', ' ', str(item.get("text", "") or "")).strip()
            if not text or sender not in ("user", "assistant"):
                continue
            if len(text) > max_chars:
                text = text[:max_chars].rstrip() + "..."
            label = "Pengguna" if sender == "user" else "Asisten"
            lines.append(f"{label}: {text}")
        return "\n".join(lines)

    @classmethod
    def _needs_contextual_rewrite(cls, query: str) -> bool:
        """Mendeteksi apakah kueri mengandung kata rujukan/lanjutan yang memerlukan konteks dialog sebelumnya."""
        q_clean, q_collapsed = cls._normalize_conversational(query)
        if not q_clean:
            return False

        words = q_clean.split()
        if len(words) > 18:
            return False

        tokens = set(words) | set(q_collapsed.split())
        followup_tokens = {
            "itu", "ini", "tersebut", "tadi", "beliau", "mereka", "bedanya",
            "perbedaannya", "kalau", "kalo", "lalu", "terus", "trus", "selanjutnya",
            "maksudnya", "detailnya", "contohnya", "it", "its", "this", "that",
            "they", "them", "those", "these", "elaborate", "more"
        }
        # "Apa itu <subjek>?" adalah pertanyaan definisi mandiri ("What is <X>?"),
        # kecuali hanya "Apa itu?" atau mengandung penanda lanjutan lain.
        if re.match(r'^apa\s+itu\s+\S+', q_clean):
            followup_tokens = followup_tokens - {"itu"}

        if tokens & followup_tokens:
            return True

        for m in re.finditer(r'\b([a-z]{3,}nya)\b', q_clean):
            if m.group(1) not in cls._NYA_EXCLUDED_WORDS:
                return True

        followup_phrases = (
            "bagaimana dengan", "gimana dengan", "apa bedanya", "lebih lanjut",
            "lebih detail", "jelaskan lagi", "ulangi", "apa hubungannya",
            "hubungan keduanya", "perbandingan keduanya", "how about", "what about",
            "tell me more", "explain more", "what is the difference", "compare them"
        )
        texts = (q_clean, q_collapsed)
        return any(
            re.search(rf'\b{re.escape(p)}\b', txt)
            for p in followup_phrases
            for txt in texts
        )

    def _rewrite_followup_query(
        self,
        query: str,
        history: Optional[List[Dict[str, str]]]
    ) -> str:
        """Menulis ulang kueri lanjutan menjadi pertanyaan pencarian mandiri jika dibutuhkan."""
        if not history or not self._gemini_configured:
            return query
        if not self._needs_contextual_rewrite(query):
            return query

        history_str = self._format_history_lines(history, max_messages=6, max_chars=280)
        if not history_str:
            return query

        prompt = QUERY_REWRITE_PROMPT.format(history=history_str, query=query)
        preferred_models = [
            settings.GEMINI_MODEL,
            "gemini-3.5-flash-lite",
            "gemini-flash-lite-latest",
            "gemini-3.6-flash",
            "gemini-flash-latest"
        ]
        try:
            raw = self._generate_with_gemini(
                prompt,
                max_output_tokens=256,
                temperature=0.0,
                timeout=8,
                allow_continuation=False,
                preferred_models=preferred_models
            )
            cleaned = (raw or "").strip()
            for line in cleaned.splitlines():
                candidate = line.strip()
                if not candidate:
                    continue
                candidate = re.sub(
                    r'^(?:Pertanyaan Mandiri|Pertanyaan|Rewritten Query|Rewritten|Standalone Question)\s*:\s*',
                    '',
                    candidate,
                    flags=re.IGNORECASE
                ).strip().strip('"\'').strip()
                if candidate and len(candidate) <= 240:
                    return candidate
        except Exception as e:
            print(f"[RAGService] Peringatan Query Rewriter (fallback ke kueri asli): {e}")

        return query

    @staticmethod
    def _normalize_conversational(query: str) -> Tuple[str, str]:
        """Menormalkan tanda baca dan huruf berulang (mis. 'haloo' -> 'halo') untuk deteksi sapaan/pujian."""
        q = (query or "").strip().lower()
        q_clean = re.sub(r'\s+', ' ', re.sub(r'[^\w\s]', ' ', q)).strip()
        q_collapsed = re.sub(r'(.)\1+', r'\1', q_clean)
        return q_clean, q_collapsed

    @classmethod
    def _detect_language(cls, query: str, preferred_language: Optional[str] = "auto") -> str:
        """Menentukan bahasa respons ('en', 'ms', atau 'id') berdasarkan preferensi atau deteksi kueri."""
        pref = (preferred_language or "auto").strip().lower()
        if pref in ("id", "ms", "en"):
            return pref

        q_clean, q_collapsed = cls._normalize_conversational(query)
        tokens = set(q_clean.split()) | set(q_collapsed.split())

        en_markers = {
            "the", "is", "are", "was", "were", "what", "who", "where", "when", "why", "how",
            "can", "could", "would", "should", "do", "does", "did", "please", "thank", "thanks",
            "hello", "hi", "hey", "good", "morning", "afternoon", "evening", "night", "you", "your",
            "me", "my", "about", "explain", "describe", "tell", "list", "define", "dance", "history",
            "music", "musical", "instrument", "instruments", "costume", "costumes", "movement",
            "movements", "philosophy", "culture", "cultural", "origin", "origins", "meaning",
            "capital", "cook", "fried", "rice", "president", "helpful", "awesome", "amazing",
            "great", "wonderful", "excellent", "brilliant", "understood", "alright", "greetings",
            "excuse", "assist", "ask", "question", "name", "love", "loved", "nice", "cool", "superb",
            "perfect", "of", "in", "for", "with", "from", "to", "a", "an", "and", "help"
        }
        id_markers = {
            "apa", "apakah", "siapa", "dimana", "kapan", "mengapa", "kenapa", "bagaimana", "gimana",
            "jelaskan", "sebutkan", "ceritakan", "uraikan", "tolong", "coba", "bisa", "bisakah",
            "boleh", "bolehkah", "saya", "aku", "kamu", "anda", "kita", "yang", "dan", "atau",
            "dari", "pada", "dalam", "untuk", "dengan", "tentang", "mengenai", "tari", "tarian",
            "gerak", "gerakan", "sejarah", "makna", "filosofi", "musik", "alat", "busana", "budaya",
            "halo", "hai", "terima", "kasih", "terimakasih", "trimakasih", "makasih", "makasi",
            "mksh", "baik", "baiklah", "oke", "siap", "permisi", "selamat", "pagi", "siang", "sore",
            "malam", "keren", "mantap", "bagus", "hebat", "membantu", "sangat", "banget", "sekali",
            "assalamualaikum", "asalamualaikum", "assalam", "asalam", "resep", "nasi", "goreng",
            "presiden", "berapa", "harga", "cara", "itu", "ini", "adalah", "merupakan", "bantu"
        }

        en_score = len(tokens & en_markers)
        id_score = len(tokens & id_markers)

        if en_score > id_score and en_score >= 1:
            return "en"
        return "id"

    @classmethod
    def _classify_conversational_intent(cls, query: str) -> Optional[str]:
        """Mengklasifikasikan kueri percakapan ringan (identity, thanks, praise, greeting, ack).
        Mengembalikan None agar pertanyaan budaya Zapin maupun pertanyaan di luar domain tetap diproses RAG.
        """
        raw = (query or "").strip().lower()
        q_clean, q_collapsed = cls._normalize_conversational(query)
        if not q_clean:
            return None

        words = q_clean.split()
        if len(words) > 10:
            return None

        tokens = set(words) | set(q_collapsed.split())
        texts = (q_clean, q_collapsed)

        def matches_any(phrases: Tuple[str, ...]) -> bool:
            return any(
                re.search(rf'\b{re.escape(p)}\b', txt)
                for p in phrases
                for txt in texts
            )

        # 1. Pertanyaan identitas asisten ZAPIN (ID & EN)
        identity_phrases = (
            "siapa kamu", "kamu siapa", "siapa namamu", "namamu siapa",
            "apa itu zapinai", "apa itu zapin ai", "tentang kamu",
            "bisa apa", "apa yang bisa kamu lakukan", "bisa bantu apa", "kamu bisa apa",
            "who are you", "what are you", "what is your name", "what s your name",
            "what is zapinai", "what is zapin ai", "about you",
            "what can you do", "how can you help"
        )
        if matches_any(identity_phrases):
            return "identity"

        # 2. Guard domain budaya Zapin (ID & EN) -> wajib masuk pipeline RAG
        domain_keywords = {
            "tahto", "pecah", "tahtim", "siku", "keluang", "marwas", "gambus",
            "teluk", "belanga", "penyengat", "siak", "hadramaut", "melayu",
            "tari", "tarian", "gerak", "gerakan", "musik", "busana", "estetika",
            "sejarah", "filosofi", "budaya", "ragam", "syair", "pengiring",
            "riau", "akulturasi",
            "dance", "dances", "dancing", "history", "origin", "origins",
            "music", "musical", "instrument", "instruments", "costume", "costumes",
            "attire", "clothing", "movement", "movements", "step", "steps",
            "philosophy", "aesthetics", "aesthetic", "culture", "cultural",
            "tradition", "traditional", "malay", "heritage", "rhythm",
            "symbol", "meaning", "accompaniment"
        }
        if tokens & domain_keywords:
            return None

        if "zapin" in tokens and len(words) > 4:
            return None

        # 2b. Kalimat pembuka tawaran bantuan / izin bertanya murni (ID & EN)
        help_verbs = {"bantu", "membantu", "tanya", "nanya", "bertanya", "help", "ask", "question"}
        help_safe_vocab = {
            "hai", "halo", "helo", "hi", "hey", "asalam", "asalamualaikum", "salam",
            "selamat", "pagi", "siang", "sore", "malam", "permisi", "punten",
            "apa", "apakah", "bisa", "bisakah", "boleh", "bolehkah", "mau", "ingin",
            "tolong", "bantu", "membantu", "tanya", "nanya", "bertanya",
            "saya", "aku", "kamu", "anda", "kita", "zapin", "zapinai", "ai", "bot",
            "dong", "ya", "nih", "gak", "ga", "ngak", "tidak", "sebentar", "sedikit",
            "baik", "baiklah", "oke", "ok", "siap", "kak", "min", "bang", "mas", "mbak",
            "hello", "good", "morning", "afternoon", "evening", "excuse", "me",
            "can", "could", "may", "would", "you", "i", "please", "help", "assist",
            "ask", "question", "something", "quick", "a", "have", "with", "just"
        }
        collapsed_words = q_collapsed.split()
        if (set(collapsed_words) & help_verbs) and all(w in help_safe_vocab for w in collapsed_words):
            return "greeting"

        # 3. Guard pertanyaan faktual / di luar topik -> masuk RAG agar ditangani fallback jika relevan rendah
        allowed_conv_questions = (
            "apa kabar", "bagaimana kabarmu", "gimana kabarmu", "apa kabarmu",
            "how are you", "how are you doing", "whats up", "what s up"
        )
        question_words = {
            "jelaskan", "sebutkan", "ceritakan", "uraikan", "berapa", "kapan",
            "dimana", "mengapa", "kenapa", "bagaimana", "siapa", "resep",
            "harga", "cara", "hitung", "buatkan", "tuliskan", "artinya",
            "definisi", "apa",
            "what", "who", "where", "when", "why", "how", "explain",
            "describe", "tell", "list", "define", "recipe", "price",
            "calculate", "write", "code", "capital"
        }
        if not matches_any(allowed_conv_questions):
            if "?" in raw or (tokens & question_words):
                return None

        # 4. Ucapan terima kasih (ID & EN)
        thanks_phrases = (
            "terima kasih", "terimakasih", "trimakasih", "makasih", "makasi",
            "mksh", "trims", "thanks", "thank you", "thank you so much",
            "thanks a lot", "many thanks", "appreciate it", "appreciated",
            "thank", "tengkyu", "tq", "thx", "ty", "matur nuwun", "syukron"
        )
        if matches_any(thanks_phrases):
            return "thanks"

        # 5. Pujian / apresiasi (ID & EN)
        praise_phrases = (
            "keren", "mantap", "mantul", "bagus", "hebat", "pintar", "pinter",
            "cerdas", "jago", "luar biasa", "good job", "nice", "awesome",
            "amazing", "great", "cool", "cakep", "sempurna", "terbaik",
            "the best", "kece", "gokil", "salut", "sangat membantu",
            "membantu banget", "suka banget", "wah bagus", "top banget", "wow",
            "brilliant", "fantastic", "wonderful", "excellent", "helpful",
            "very helpful", "so helpful", "well done", "impressive", "smart",
            "love it", "loved it", "superb", "perfect"
        )
        if matches_any(praise_phrases):
            return "praise"

        # 6. Sapaan & salam (ID & EN)
        greeting_phrases = (
            "hai", "hay", "halo", "helo", "hello", "hi", "hey",
            "assalamualaikum", "asalamualaikum", "assalam", "asalam", "salam",
            "selamat pagi", "selamat siang", "selamat sore", "selamat malam",
            "pagi", "siang", "sore", "malam", "permisi", "punten",
            "apa kabar", "apa kabarmu", "bagaimana kabarmu", "gimana kabarmu",
            "good morning", "good afternoon", "good evening", "good night",
            "how are you", "how are you doing", "greetings", "excuse me",
            "whats up", "what s up", "hi there", "hello there",
            "tes", "test", "ping"
        )
        if matches_any(greeting_phrases):
            return "greeting"

        # 7. Balasan / persetujuan singkat (ID & EN)
        ack_phrases = (
            "baiklah", "baik", "oke", "ok", "okay", "sip", "siap",
            "paham", "mengerti", "noted", "oh begitu", "oh gitu",
            "alright", "all right", "got it", "understood", "sure",
            "sounds good", "fine", "i see"
        )
        if len(words) <= 4 and matches_any(ack_phrases):
            return "ack"

        return None

    @classmethod
    def _is_zapin_domain_query(cls, query: str) -> bool:
        """Mendeteksi apakah kueri secara spesifik membahas domain Tari Zapin Melayu Riau."""
        q_clean, q_collapsed = cls._normalize_conversational(query)
        if not q_clean:
            return False

        tokens = set(q_clean.split()) | set(q_collapsed.split())
        zapin_tokens = {
            "zapin", "zafin", "zaffan", "zapinai", "tahto", "tahtim", "pecah",
            "marwas", "gambus", "belanga", "tanjak", "songket", "hadramaut",
            "penyengat", "siak", "bengkalis", "meskom", "wainab", "kopak",
            "keluang", "rebana", "dok"
        }
        if tokens & zapin_tokens:
            return True

        zapin_phrases = (
            "teluk belanga", "cekak musang", "kain samping", "baju kurung",
            "siku keluang", "titi batang", "anak ayam", "melayu riau",
            "tari melayu", "tarian melayu", "budaya melayu", "adat melayu",
            "ragam gerak", "gerak sembah", "gerak alif", "gerak sut",
            "malay dance", "riau malay"
        )
        texts = (q_clean, q_collapsed)
        return any(
            re.search(rf'\b{re.escape(p)}\b', txt)
            for p in zapin_phrases
            for txt in texts
        )

    @classmethod
    def _is_conversational_query(cls, query: str) -> bool:
        """Mendeteksi apakah kueri berupa sapaan, pujian, identitas, atau ucapan terima kasih."""
        return cls._classify_conversational_intent(query) is not None

    @classmethod
    def is_placeholder_title(cls, title: Optional[str]) -> bool:
        """Memeriksa apakah judul sesi masih default atau sekadar sapaan singkat."""
        if not title or not title.strip():
            return True
        clean = title.strip()
        if clean in ("Obrolan Baru", "Percakapan Budaya Zapin"):
            return True
        return cls._is_conversational_query(clean)

    @classmethod
    def generate_conversation_title(
        cls,
        query: str,
        sources: Optional[List[Dict[str, Any]]] = None
    ) -> Optional[str]:
        """Menghasilkan judul topik ringkas dari pertanyaan inti pengguna tanpa menyertakan sapaan."""
        clean_q = (query or "").strip()
        if not clean_q or cls._is_conversational_query(clean_q):
            return None

        text = re.sub(r'[?!.\s]+$', '', clean_q).strip()
        text = re.sub(r'^[,\s:;-]+', '', text).strip()

        prefixes = [
            "assalamu'alaikum", "assalamualaikum", "permisi", "selamat pagi",
            "selamat siang", "selamat sore", "selamat malam", "halo", "hai", "hello",
            "hi there", "hello there", "good morning", "good afternoon", "good evening",
            "hi", "please", "can you", "could you", "tell me about", "what are",
            "what is", "how does", "how is", "explain", "describe",
            "tolong", "coba", "bisakah", "bisa", "apa saja", "apa itu", "apakah", "apa",
            "bagaimanakah", "bagaimana", "jelaskanlah", "jelaskan", "sebutkanlah",
            "sebutkan", "ceritakanlah", "ceritakan", "berikanlah", "berikan",
            "uraikanlah", "uraikan", "darimana", "dari mana", "siapa", "kapan",
            "mengapa", "kenapa", "mengenai", "tentang"
        ]

        changed = True
        while changed and text:
            changed = False
            lower_text = text.lower()
            for p in prefixes:
                m = re.match(rf'^{re.escape(p)}(?:\s+|,\s*)+(.+)$', lower_text)
                if m:
                    offset = len(lower_text) - len(m.group(1))
                    text = text[offset:].strip(" ,:-")
                    changed = True
                    break

        if len(text) < 3:
            if sources and isinstance(sources, list) and len(sources) > 0:
                cat = str(sources[0].get("cultural_category", "")).strip()
                if cat:
                    text = cat
            if len(text) < 3:
                text = re.sub(r'[?!.\s]+$', '', clean_q).strip()

        small_words = {
            "dan", "di", "ke", "dari", "pada", "dalam", "yang", "untuk", "atau", "dengan",
            "of", "in", "the", "and", "or", "to", "for", "with", "from", "about", "on"
        }
        formatted_words = []
        for idx, word in enumerate(text.split()):
            if len(word) > 1 and word.isupper():
                formatted_words.append(word)
            elif idx > 0 and word.lower() in small_words:
                formatted_words.append(word.lower())
            else:
                formatted_words.append(word[0].upper() + word[1:].lower())

        formatted = " ".join(formatted_words).strip()
        max_len = 45
        if len(formatted) > max_len:
            cut = formatted[: max_len - 3].rfind(" ")
            if cut > 12:
                formatted = formatted[:cut].rstrip() + "..."
            else:
                formatted = formatted[: max_len - 3].rstrip() + "..."

        return formatted or None

    def _generate_conversational_response(
        self,
        query: str,
        intent: Optional[str] = None,
        lang: str = "id"
    ) -> str:
        """Menghasilkan respon ramah dan sopan sesuai bahasa (Indonesia atau Inggris) untuk sapaan/pujian."""
        resolved_intent = intent or self._classify_conversational_intent(query)

        if lang == "en":
            if resolved_intent == "thanks":
                return (
                    "You're welcome! Glad I could help. Feel free to ask anytime about "
                    "the art, movements, traditional music, attire, or history of **Malay Riau Zapin Dance**."
                )

            if resolved_intent == "praise":
                return (
                    "Thank you for the kind words! I'm glad the information about **Malay Zapin Dance** "
                    "was helpful. Feel free to ask if you'd like to explore more about its movements, "
                    "instruments, philosophy, or history!"
                )

            if resolved_intent == "ack":
                return (
                    "Alright, got it! Whenever you'd like to ask anything else about "
                    "**Malay Riau Zapin Dance culture**, feel free to type your question."
                )

            if resolved_intent == "identity":
                return (
                    "I am **ZapinAI Cultural Assistant**, an AI assistant powered by "
                    "*Retrieval-Augmented Generation (RAG)* and *Sentence-BERT*. My role is to help you "
                    "explore authentic, expert-validated knowledge about the art, traditions, movements, "
                    "attire, and history of **Malay Zapin Dance**."
                )

            return (
                "Hello! Welcome to **ZapinAI Cultural Assistant**.\n\n"
                "I am designed to share authentic knowledge about **Malay Riau Zapin Dance culture** "
                "grounded in expert-validated texts and research documents.\n\n"
                "You can ask me questions such as:\n"
                "- What is the philosophy behind the **Tahto**, **Pecah**, or **Tahtim** movements?\n"
                "- What role do **Marwas** and **Gambus** instruments play in Zapin?\n"
                "- How did Zapin dance acculturate from Hadramaut to Riau and Siak?\n"
                "- What traditional Malay attire ethics apply, such as **Teluk Belanga** and **Kain Samping**?\n\n"
                "Go ahead and ask anything you'd like to know!"
            )

        if resolved_intent == "thanks":
            return (
                "Sama-sama! Senang dapat membantu Anda. Jangan ragu bertanya kembali seputar "
                "seni, ragam gerak, musik pengiring, busana, atau sejarah **Tari Zapin Melayu Riau**."
            )

        if resolved_intent == "praise":
            return (
                "Terima kasih atas apresiasinya! Senang informasi mengenai budaya **Tari Zapin Melayu** "
                "bisa bermanfaat untuk Anda. Jika ada hal lain seputar ragam gerak, alat musik, "
                "filosofi, atau sejarah Zapin yang ingin ditanyakan, silakan langsung sampaikan ya!"
            )

        if resolved_intent == "ack":
            return (
                "Baik, siap! Jika ada hal lain yang ingin Anda tanyakan mengenai "
                "**Seni Budaya Tari Zapin Melayu Riau**, silakan langsung tulis pertanyaannya ya."
            )

        if resolved_intent == "identity":
            return (
                "Saya adalah **ZapinAI Cultural Assistant**, asisten cerdas berbasis *Retrieval-Augmented Generation (RAG)* "
                "dan *Sentence-BERT*. Tugas saya adalah membantu Anda mengakses pengetahuan otentik tentang seni, tradisi, "
                "ragam gerak, tata busana, dan sejarah **Tari Zapin Melayu** yang telah divalidasi oleh para pakar budaya."
            )

        return (
            "Halo! Selamat datang di **ZapinAI Cultural Assistant**.\n\n"
            "Saya adalah asisten cerdas yang didesain khusus untuk menyajikan pengetahuan otentik tentang **Seni Budaya Tari Zapin Melayu** "
            "berdasarkan naskah dan buku yang telah divalidasi oleh pakar.\n\n"
            "Anda dapat menanyakan hal-hal seperti:\n"
            "- Makna filosofis gerak **Tahto**, **Pecah**, atau **Tahtim**\n"
            "- Peran alat musik tradisional **Marwas** dan **Gambus**\n"
            "- Sejarah akulturasi Zapin dari Hadramaut hingga Kesultanan Siak\n"
            "- Tata etika busana Melayu seperti **Teluk Belanga** dan **Kain Samping**\n\n"
            "Silakan ajukan pertanyaan yang ingin Anda ketahui!"
        )

    def generate_response(
        self,
        query: str,
        top_k: int = None,
        threshold: float = None,
        language: Optional[str] = "auto",
        conversation_history: Optional[List[Dict[str, str]]] = None
    ) -> Dict[str, Any]:
        """Menjalankan siklus lengkap RAG: Retrieval -> Prompt Grounding -> LLM Synthesis -> Source Attribution."""
        if not self._gemini_configured:
            self._check_llm_config()
        clean_q = query.strip()
        lang = self._detect_language(clean_q, language)

        # 0. Penanganan Khusus untuk Sapaan / Pujian / Percakapan Ramah (Respon instan lokal tanpa antre LLM)
        conv_intent = self._classify_conversational_intent(clean_q)
        if conv_intent:
            greeting_ans = self._generate_conversational_response(clean_q, intent=conv_intent, lang=lang)
            return {
                "query": clean_q,
                "answer": greeting_ans,
                "sources": [],
                "cited_citations": [],
                "retrieval_method": "Conversational Greeting",
                "retrieved_count": 0,
                "highest_similarity": 1.0,
                "source_traceability_rate": 1.0,
                "rewritten_query": None
            }

        # 1. Kondensasi Kueri Lanjutan (Multi-Turn) & Retrieval dengan Sentence-BERT
        search_query = self._rewrite_followup_query(clean_q, conversation_history)
        t_ret_start = time.perf_counter()
        effective_threshold = threshold if threshold is not None else 0.22
        retrieved_chunks = self.retrieve_context(search_query, top_k=top_k, threshold=effective_threshold)
        t_ret = time.perf_counter() - t_ret_start

        if not retrieved_chunks:
            routed_chitchat = self._route_unmatched_query_with_gemini(clean_q, lang=lang)
            if routed_chitchat:
                return {
                    "query": clean_q,
                    "answer": routed_chitchat,
                    "sources": [],
                    "cited_citations": [],
                    "retrieval_method": "Hybrid Query Router (LLM Chitchat)",
                    "retrieved_count": 0,
                    "highest_similarity": 1.0,
                    "source_traceability_rate": 1.0,
                    "rewritten_query": search_query if search_query != clean_q else None
                }

            is_zapin_topic = (
                self._is_zapin_domain_query(search_query)
                or self._is_zapin_domain_query(clean_q)
            )
            if is_zapin_topic:
                if lang == "en":
                    fallback_msg = (
                        "Based on our current expert-validated Zapin cultural knowledge base, "
                        f"information on the topic *\"{clean_q}\"* is not recorded in our verified documents.\n\n"
                        "- **Suggestion:** Please rephrase your question to be more specific to **Malay Riau Zapin Dance culture**.\n"
                        "- Or try related keywords such as: *Tahto movement, Pecah movement, Marwas percussion, Gambus, Teluk Belanga attire, or Hadramaut history*."
                    )
                else:
                    fallback_msg = (
                        "Berdasarkan pangkalan data pengetahuan budaya Zapin yang telah divalidasi oleh pakar saat ini, "
                        f"informasi mengenai topik *\"{clean_q}\"* belum tercatat dalam dokumen terverifikasi kami.\n\n"
                        "- **Saran:** Coba susun ulang pertanyaan Anda agar lebih spesifik mengenai Seni Budaya Tari Zapin Melayu Riau.\n"
                        "- Atau coba gunakan kata kunci terkait seperti: *gerak Tahto, gerak Pecah, alat musik Marwas, Gambus, busana Teluk Belanga, atau sejarah Hadramaut*."
                    )
            else:
                if lang == "en":
                    fallback_msg = (
                        f"Sorry, I do not know or cannot answer questions regarding *\"{clean_q}\"* "
                        "because it is outside the scope of **Malay Riau Zapin Dance Cultural Heritage** "
                        "recorded in our expert-validated documents.\n\n"
                        "You can ask about Zapin Dance topics such as *Tahto movement, Pecah movement, "
                        "Marwas & Gambus instruments, Teluk Belanga attire, or Hadramaut history*."
                    )
                else:
                    fallback_msg = (
                        f"Maaf, saya tidak mengetahui atau tidak dapat menjawab pertanyaan mengenai *\"{clean_q}\"* "
                        "karena berada di luar cakupan **Seni Budaya Tari Zapin Melayu Riau** "
                        "yang tercatat dalam dokumen tervalidasi kami.\n\n"
                        "Anda dapat menanyakan topik seputar Tari Zapin, seperti *gerak Tahto, gerak Pecah, "
                        "alat musik Marwas & Gambus, busana Teluk Belanga, atau sejarah Hadramaut*."
                    )
            return {
                "query": clean_q,
                "answer": fallback_msg,
                "sources": [],
                "retrieval_method": "Sentence-BERT Dense Semantic",
                "retrieved_count": 0,
                "source_traceability_rate": 0.0,
                "rewritten_query": search_query if search_query != clean_q else None
            }

        # 2. Persiapan Prompt & Sumber Referensi
        if lang == "en":
            language_instruction = (
                "Provide a clear, well-structured, polite answer in natural English "
                "(even if the validated reference excerpts are written in Indonesian), "
                "translating concepts accurately while preserving original Zapin cultural terms (e.g., Tahto, Marwas, Gambus)."
            )
        elif lang == "ms":
            language_instruction = (
                "Berikan jawaban yang terstruktur, jelas, dan santun menggunakan Bahasa Melayu Riau yang sopan dan beradat."
            )
        else:
            language_instruction = (
                "Berikan jawaban yang terstruktur, jelas, menggunakan Bahasa Indonesia yang baik dan santun."
            )

        context_str, source_references = self._format_context_for_prompt(retrieved_chunks)
        formatted_hist = self._format_history_lines(conversation_history, max_messages=4, max_chars=260)
        history_block = (
            "\nRingkasan Riwayat Percakapan Sebelumnya (HANYA untuk memahami alur dialog/rujukan, BUKAN sumber fakta):\n"
            f"{formatted_hist}\n"
            if formatted_hist
            else ""
        )
        prompt_query = (
            f"{clean_q} (Konteks lanjutan: {search_query})"
            if search_query != clean_q
            else clean_q
        )
        full_prompt = RAG_GENERATION_PROMPT.format(
            system_persona=ZAPIN_SYSTEM_PERSONA,
            history_block=history_block,
            context_str=context_str,
            language_instruction=language_instruction,
            query=prompt_query
        )

        # 3. Pemanggilan LLM
        t_llm_start = time.perf_counter()
        self._last_llm_model = "local-fallback"
        if self._gemini_configured:
            try:
                answer = self._generate_with_gemini(full_prompt)
            except Exception as e:
                print(f"[RAGService] Error generating with Gemini API: {e}")
                answer = self._generate_local_fallback(query, retrieved_chunks, lang=lang)
        else:
            answer = self._generate_local_fallback(query, retrieved_chunks, lang=lang)
        t_llm = time.perf_counter() - t_llm_start

        print(f"[RAGService] Retrieval: {t_ret:.2f}s | LLM ({self._last_llm_model}): {t_llm:.2f}s")

        # 4. Keterlacakan Sumber (Traceability Analysis)
        cited_numbers = [int(num) for num in re.findall(r'\[(\d+)\]', answer)]
        valid_citations = [n for n in cited_numbers if 1 <= n <= len(source_references)]

        traceability_rate = 1.0 if (len(cited_numbers) > 0 and len(valid_citations) == len(cited_numbers)) else 0.8

        return {
            "query": clean_q,
            "answer": answer,
            "sources": source_references,
            "cited_citations": list(set(valid_citations)),
            "retrieval_method": "Sentence-BERT Dense Semantic",
            "retrieved_count": len(retrieved_chunks),
            "highest_similarity": retrieved_chunks[0]["similarity_score"] if retrieved_chunks else 0.0,
            "source_traceability_rate": traceability_rate,
            "rewritten_query": search_query if search_query != clean_q else None
        }

    def generate_baseline_no_rag(self, query: str) -> Dict[str, Any]:
        """Baseline 1: Menghasilkan jawaban menggunakan LLM saja (tanpa konteks RAG)."""
        if not self._gemini_configured:
            self._check_llm_config()
        prompt = BASELINE_NO_RAG_PROMPT.format(query=query)

        if self._gemini_configured:
            try:
                answer = self._generate_with_gemini(prompt)
            except Exception as e:
                answer = f"Error memanggil LLM: {e}"
        else:
            answer = (
                "Ini adalah simulasi jawaban Raw LLM (tanpa RAG). Pada model murni tanpa retrieval konteks tervalidasi, "
                "jawaban berpotensi mengalami halusinasi atau ketidakakuratan detail sejarah dan ragam gerak Tari Zapin."
            )

        return {
            "query": query,
            "answer": answer,
            "sources": [],
            "retrieval_method": "None (Raw Baseline LLM)",
            "retrieved_count": 0,
            "source_traceability_rate": 0.0
        }

rag_service = RAGService()
 