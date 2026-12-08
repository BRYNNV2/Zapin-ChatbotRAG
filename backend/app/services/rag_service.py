import re
import os
import time
import requests
from typing import List, Dict, Any, Optional, Tuple
from app.core.config import settings
from app.core.prompts import ZAPIN_SYSTEM_PERSONA, RAG_GENERATION_PROMPT, BASELINE_NO_RAG_PROMPT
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
        timeout: int = 30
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
                    "maxOutputTokens": 4096,
                    "temperature": 0.3
                }
            },
            timeout=timeout
        )

    def _generate_with_gemini(self, prompt: str) -> str:
        """Memanggil Google Gemini REST API dengan timeout memadai, multi-part extraction, dan auto-continuation."""
        raw_candidates = [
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
                resp = self._call_gemini_contents(model_name, initial_contents, timeout=30)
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
                            if finish_reason == "MAX_TOKENS":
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
                                    cont_resp = self._call_gemini_contents(model_name, cont_contents, timeout=30)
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

    def _generate_local_fallback(self, query: str, chunks: List[Dict[str, Any]]) -> str:
        """Fallback cerdas jika API Gemini sedang sibuk atau API Key belum diisi."""
        if not chunks:
            return "Berdasarkan pangkalan data pengetahuan budaya Zapin yang telah divalidasi pakar saat ini, informasi mengenai pertanyaan tersebut belum tercatat dalam dokumen terverifikasi kami."

        best_chunk = chunks[0]
        summary = (
            f"Berdasarkan kajian budaya Zapin tervalidasi oleh pakar [{best_chunk.get('validator_name', 'Pakar Budaya Zapin')}], "
            f"informasi mengenai pertanyaan Anda dapat dirujuk sebagai berikut:\n\n"
        )

        for i, c in enumerate(chunks[:3]):
            summary += f"- {c['text'].strip()} [{i+1}]\n\n"

        summary += "*(Catatan: Anda dapat memasukkan Google Gemini API Key pada file `.env` untuk sintesis gaya bahasa LLM yang sepenuhnya dinamis).* "
        return summary

    @staticmethod
    def _normalize_conversational(query: str) -> Tuple[str, str]:
        """Menormalkan tanda baca dan huruf berulang (mis. 'haloo' -> 'halo') untuk deteksi sapaan/pujian."""
        q = (query or "").strip().lower()
        q_clean = re.sub(r'\s+', ' ', re.sub(r'[^\w\s]', ' ', q)).strip()
        q_collapsed = re.sub(r'(.)\1+', r'\1', q_clean)
        return q_clean, q_collapsed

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

        # 1. Pertanyaan identitas asisten ZAPIN
        identity_phrases = (
            "siapa kamu", "kamu siapa", "siapa namamu", "namamu siapa",
            "apa itu zapinai", "apa itu zapin ai", "tentang kamu",
            "bisa apa", "apa yang bisa kamu lakukan", "bisa bantu apa", "kamu bisa apa"
        )
        if matches_any(identity_phrases):
            return "identity"

        # 2. Guard domain budaya Zapin -> wajib masuk pipeline RAG
        domain_keywords = {
            "tahto", "pecah", "tahtim", "siku", "keluang", "marwas", "gambus",
            "teluk", "belanga", "penyengat", "siak", "hadramaut", "melayu",
            "tari", "tarian", "gerak", "gerakan", "musik", "busana", "estetika",
            "sejarah", "filosofi", "budaya", "ragam", "syair", "pengiring",
            "riau", "akulturasi"
        }
        if tokens & domain_keywords:
            return None

        if "zapin" in tokens and len(words) > 4:
            return None

        # 2b. Kalimat pembuka tawaran bantuan / izin bertanya murni (tanpa topik di luar Zapin)
        help_verbs = {"bantu", "membantu", "tanya", "nanya", "bertanya"}
        help_safe_vocab = {
            "hai", "halo", "helo", "hi", "hey", "asalam", "asalamualaikum", "salam",
            "selamat", "pagi", "siang", "sore", "malam", "permisi", "punten",
            "apa", "apakah", "bisa", "bisakah", "boleh", "bolehkah", "mau", "ingin",
            "tolong", "bantu", "membantu", "tanya", "nanya", "bertanya",
            "saya", "aku", "kamu", "anda", "kita", "zapin", "zapinai", "ai", "bot",
            "dong", "ya", "nih", "gak", "ga", "ngak", "tidak", "sebentar", "sedikit",
            "baik", "baiklah", "oke", "ok", "siap", "kak", "min", "bang", "mas", "mbak"
        }
        collapsed_words = q_collapsed.split()
        if (set(collapsed_words) & help_verbs) and all(w in help_safe_vocab for w in collapsed_words):
            return "greeting"

        # 3. Guard pertanyaan faktual / di luar topik -> masuk RAG agar ditangani fallback jika relevan rendah
        allowed_conv_questions = (
            "apa kabar", "bagaimana kabarmu", "gimana kabarmu", "apa kabarmu"
        )
        question_words = {
            "jelaskan", "sebutkan", "ceritakan", "uraikan", "berapa", "kapan",
            "dimana", "mengapa", "kenapa", "bagaimana", "siapa", "resep",
            "harga", "cara", "hitung", "buatkan", "tuliskan", "artinya",
            "definisi", "apa"
        }
        if not matches_any(allowed_conv_questions):
            if "?" in raw or (tokens & question_words):
                return None

        # 4. Ucapan terima kasih
        thanks_phrases = (
            "terima kasih", "makasih", "makasi", "trims", "thanks",
            "thank you", "thank", "tq", "thx", "matur nuwun", "syukron"
        )
        if matches_any(thanks_phrases):
            return "thanks"

        # 5. Pujian / apresiasi
        praise_phrases = (
            "keren", "mantap", "mantul", "bagus", "hebat", "pintar", "pinter",
            "cerdas", "jago", "luar biasa", "good job", "nice", "awesome",
            "amazing", "great", "cool", "cakep", "sempurna", "terbaik",
            "the best", "kece", "gokil", "salut", "sangat membantu",
            "membantu banget", "suka banget", "wah bagus", "top banget", "wow"
        )
        if matches_any(praise_phrases):
            return "praise"

        # 6. Sapaan & salam
        greeting_phrases = (
            "hai", "halo", "helo", "hello", "hi", "hey",
            "assalamualaikum", "asalamualaikum", "assalam", "asalam", "salam",
            "selamat pagi", "selamat siang", "selamat sore", "selamat malam",
            "pagi", "siang", "sore", "malam", "permisi", "punten",
            "apa kabar", "apa kabarmu", "bagaimana kabarmu", "gimana kabarmu",
            "tes", "test", "ping"
        )
        if matches_any(greeting_phrases):
            return "greeting"

        # 7. Balasan / persetujuan singkat
        ack_phrases = (
            "baiklah", "baik", "oke", "ok", "okay", "sip", "siap",
            "paham", "mengerti", "noted", "oh begitu", "oh gitu"
        )
        if len(words) <= 4 and matches_any(ack_phrases):
            return "ack"

        return None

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

        small_words = {"dan", "di", "ke", "dari", "pada", "dalam", "yang", "untuk", "atau", "dengan"}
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

    def _generate_conversational_response(self, query: str, intent: Optional[str] = None) -> str:
        """Menghasilkan respon ramah dan sopan untuk sapaan, pujian, terima kasih, atau pengenalan."""
        resolved_intent = intent or self._classify_conversational_intent(query)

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

    def generate_response(self, query: str, top_k: int = None, threshold: float = None) -> Dict[str, Any]:
        """Menjalankan siklus lengkap RAG: Retrieval -> Prompt Grounding -> LLM Synthesis -> Source Attribution."""
        if not self._gemini_configured:
            self._check_llm_config()
        clean_q = query.strip()

        # 0. Penanganan Khusus untuk Sapaan / Pujian / Percakapan Ramah (Respon instan lokal tanpa antre LLM)
        conv_intent = self._classify_conversational_intent(clean_q)
        if conv_intent:
            greeting_ans = self._generate_conversational_response(clean_q, intent=conv_intent)
            return {
                "query": clean_q,
                "answer": greeting_ans,
                "sources": [],
                "cited_citations": [],
                "retrieval_method": "Conversational Greeting",
                "retrieved_count": 0,
                "highest_similarity": 1.0,
                "source_traceability_rate": 1.0
            }

        # 1. Retrieval dengan Sentence-BERT
        t_ret_start = time.perf_counter()
        effective_threshold = threshold if threshold is not None else 0.22
        retrieved_chunks = self.retrieve_context(clean_q, top_k=top_k, threshold=effective_threshold)
        t_ret = time.perf_counter() - t_ret_start

        if not retrieved_chunks:
            fallback_msg = (
                "Berdasarkan pangkalan data pengetahuan budaya Zapin yang telah divalidasi oleh pakar saat ini, "
                f"informasi mengenai topik *\"{clean_q}\"* belum tercatat dalam dokumen terverifikasi kami.\n\n"
                "- **Saran:** Coba susun ulang pertanyaan Anda agar lebih spesifik mengenai Seni Budaya Tari Zapin Melayu Riau.\n"
                "- Atau coba gunakan kata kunci terkait seperti: *gerak Tahto, gerak Pecah, alat musik Marwas, Gambus, busana Teluk Belanga, atau sejarah Hadramaut*."
            )
            return {
                "query": clean_q,
                "answer": fallback_msg,
                "sources": [],
                "retrieval_method": "Sentence-BERT Dense Semantic",
                "retrieved_count": 0,
                "source_traceability_rate": 0.0
            }

        # 2. Persiapan Prompt & Sumber Referensi
        context_str, source_references = self._format_context_for_prompt(retrieved_chunks)
        full_prompt = RAG_GENERATION_PROMPT.format(
            system_persona=ZAPIN_SYSTEM_PERSONA,
            context_str=context_str,
            query=query
        )

        # 3. Pemanggilan LLM
        t_llm_start = time.perf_counter()
        self._last_llm_model = "local-fallback"
        if self._gemini_configured:
            try:
                answer = self._generate_with_gemini(full_prompt)
            except Exception as e:
                print(f"[RAGService] Error generating with Gemini API: {e}")
                answer = self._generate_local_fallback(query, retrieved_chunks)
        else:
            answer = self._generate_local_fallback(query, retrieved_chunks)
        t_llm = time.perf_counter() - t_llm_start

        print(f"[RAGService] Retrieval: {t_ret:.2f}s | LLM ({self._last_llm_model}): {t_llm:.2f}s")

        # 4. Keterlacakan Sumber (Traceability Analysis)
        cited_numbers = [int(num) for num in re.findall(r'\[(\d+)\]', answer)]
        valid_citations = [n for n in cited_numbers if 1 <= n <= len(source_references)]

        traceability_rate = 1.0 if (len(cited_numbers) > 0 and len(valid_citations) == len(cited_numbers)) else 0.8

        return {
            "query": query,
            "answer": answer,
            "sources": source_references,
            "cited_citations": list(set(valid_citations)),
            "retrieval_method": "Sentence-BERT Dense Semantic",
            "retrieved_count": len(retrieved_chunks),
            "highest_similarity": retrieved_chunks[0]["similarity_score"] if retrieved_chunks else 0.0,
            "source_traceability_rate": traceability_rate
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
 