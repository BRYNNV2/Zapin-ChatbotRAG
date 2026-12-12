import uuid
from datetime import datetime
from fastapi import APIRouter, HTTPException, Depends, Header, Request, status
from pydantic import BaseModel, Field
from typing import Optional, List, Dict, Any
from sqlalchemy.orm import Session
from app.services.rag_service import rag_service
from app.db.session import get_db
from app.db.models import Conversation, ChatMessage, User
from app.api.routes_auth import get_current_user_id_optional, get_current_user
from app.core.rate_limiter import get_client_ip, check_rate_limit

router = APIRouter(prefix="/chat", tags=["Chat"])

class ChatHistoryItem(BaseModel):
    sender: str = Field(..., max_length=20)
    text: str = Field(..., max_length=1500)

class ChatRequest(BaseModel):
    query: str = Field(..., max_length=2000, description="Pertanyaan seputar budaya Zapin")
    top_k: Optional[int] = Field(4, ge=1, le=10, description="Jumlah konteks teratas yang diambil")
    threshold: Optional[float] = Field(0.30, ge=0.0, le=1.0, description="Ambang batas kemiripan semantik")
    language: Optional[str] = Field("auto", description="Preferensi bahasa respons (auto/id/ms/en)")
    session_id: Optional[str] = Field(None, description="ID sesi percakapan untuk disimpan di database")
    history: Optional[List[ChatHistoryItem]] = Field(default=None, max_length=12, description="Riwayat pesan terakhir untuk konteks multi-turn")
    regenerate: Optional[bool] = Field(False, description="Jika True, mengganti balasan AI terakhir tanpa menggandakan pesan pengguna")

class CompareRequest(BaseModel):
    query: str = Field(..., max_length=2000, description="Pertanyaan untuk perbandingan RAG vs Baseline")

class MessageRatingRequest(BaseModel):
    rating: Optional[str] = Field(None, description="Nilai rating: 'up', 'down', atau None untuk membatalkan")
    note: Optional[str] = Field(None, max_length=500, description="Catatan umpan balik opsional")

@router.post("/query")
def ask_zapin_assistant(
    req: ChatRequest,
    db: Session = Depends(get_db),
    authorization: Optional[str] = Header(None),
    current_user_id: Optional[str] = Depends(get_current_user_id_optional),
    request: Request = None,
):
    """Endpoint utama dialog AI Cultural Assistant Budaya Zapin berbasis RAG Sentence-BERT."""
    clean_q = req.query.strip()
    if not clean_q:
        raise HTTPException(status_code=400, detail="Pertanyaan tidak boleh kosong.")

    client_ip = get_client_ip(request)
    allowed, retry_after = check_rate_limit("chat_query_ip", client_ip, max_requests=30, window_seconds=60)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Terlalu banyak permintaan chat. Coba lagi dalam {retry_after} detik."
        )

    if authorization and authorization.strip() and current_user_id is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sesi login telah berakhir atau tidak valid. Silakan masuk kembali."
        )

    target_conv = None
    if req.session_id and db and not req.session_id.startswith("guest-"):
        target_conv = db.query(Conversation).filter(Conversation.id == req.session_id).first()
        if target_conv and target_conv.user_id:
            if not current_user_id:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Autentikasi diperlukan untuk menyimpan ke sesi percakapan ini."
                )
            if target_conv.user_id != current_user_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Tidak memiliki akses ke sesi percakapan ini."
                )

    try:
        # 1. Susun riwayat percakapan terakhir (PostgreSQL untuk sesi akun, fallback req.history untuk tamu)
        resolved_history: List[Dict[str, str]] = []
        if target_conv and db:
            db_recent = (
                db.query(ChatMessage)
                .filter(ChatMessage.conversation_id == target_conv.id)
                .order_by(ChatMessage.created_at.desc())
                .limit(8)
                .all()
            )
            chronological = list(reversed(db_recent))
            if req.regenerate and chronological:
                if chronological[-1].sender == "assistant":
                    chronological.pop()
                if chronological and chronological[-1].sender == "user" and (chronological[-1].text or "").strip() == clean_q:
                    chronological.pop()

            for msg in chronological[-6:]:
                clean_text = (msg.text or "").strip()
                if msg.sender in ("user", "assistant") and clean_text:
                    resolved_history.append({
                        "sender": msg.sender,
                        "text": clean_text[:600]
                    })

        if not resolved_history and req.history:
            for item in req.history[-6:]:
                sender = (item.sender or "").strip().lower()
                clean_text = (item.text or "").strip()
                if sender in ("user", "assistant") and clean_text:
                    resolved_history.append({
                        "sender": sender,
                        "text": clean_text[:600]
                    })

        # 2. Jalankan siklus RAG Sentence-BERT
        effective_query_for_title = clean_q
        response = rag_service.generate_response(
            query=clean_q,
            top_k=req.top_k,
            threshold=req.threshold,
            language=req.language,
            conversation_history=resolved_history
        )
        if response.get("rewritten_query"):
            effective_query_for_title = response["rewritten_query"]

        if response.get("retrieval_method") in ("Conversational Greeting", "Hybrid Query Router (LLM Chitchat)"):
            suggested_title = None
        else:
            suggested_title = rag_service.generate_conversation_title(
                effective_query_for_title, response.get("sources")
            )
        resolved_session_title = suggested_title

        # 3. Jika session_id disediakan, db aktif, dan bukan mode tamu, simpan percakapan ke PostgreSQL
        saved_assistant_msg_id = None
        if target_conv and db:
            try:
                conv = target_conv
                if conv:
                    replaced_in_place = False
                    if req.regenerate:
                        latest_msg = (
                            db.query(ChatMessage)
                            .filter(ChatMessage.conversation_id == conv.id)
                            .order_by(ChatMessage.created_at.desc())
                            .first()
                        )
                        if latest_msg and latest_msg.sender == "assistant":
                            latest_msg.text = response.get("answer", "")
                            latest_msg.sources = response.get("sources", [])
                            latest_msg.rating = None
                            latest_msg.rating_note = None
                            latest_msg.created_at = datetime.utcnow()
                            saved_assistant_msg_id = latest_msg.id
                            replaced_in_place = True
                        elif latest_msg and latest_msg.sender == "user" and (latest_msg.text or "").strip() == clean_q:
                            assistant_msg = ChatMessage(
                                id=str(uuid.uuid4()),
                                conversation_id=conv.id,
                                sender="assistant",
                                text=response.get("answer", ""),
                                sources=response.get("sources", []),
                                created_at=datetime.utcnow()
                            )
                            db.add(assistant_msg)
                            saved_assistant_msg_id = assistant_msg.id
                            replaced_in_place = True

                    if not replaced_in_place:
                        user_msg = ChatMessage(
                            id=str(uuid.uuid4()),
                            conversation_id=conv.id,
                            sender="user",
                            text=clean_q,
                            sources=[],
                            created_at=datetime.utcnow()
                        )
                        db.add(user_msg)

                        assistant_msg = ChatMessage(
                            id=str(uuid.uuid4()),
                            conversation_id=conv.id,
                            sender="assistant",
                            text=response.get("answer", ""),
                            sources=response.get("sources", []),
                            created_at=datetime.utcnow()
                        )
                        db.add(assistant_msg)
                        saved_assistant_msg_id = assistant_msg.id

                    # Update judul percakapan jika masih default/sapaan dan sudah ada topik inti
                    if suggested_title and rag_service.is_placeholder_title(conv.title):
                        conv.title = suggested_title

                    resolved_session_title = conv.title
                    conv.updated_at = datetime.utcnow()
                    db.commit()
            except Exception as db_err:
                print(f"[ChatRoute] Peringatan penyimpanan ke database: {db_err}")
                db.rollback()

        response["message_id"] = saved_assistant_msg_id
        response["session_title"] = resolved_session_title
        return response
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Terjadi kesalahan pemrosesan RAG: {str(e)}")

@router.post("/messages/{message_id}/rating")
def rate_assistant_message(
    message_id: str,
    req: MessageRatingRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    request: Request = None,
):
    """Menyimpan atau membatalkan rating (👍/👎) pada pesan balasan AI milik pengguna."""
    client_ip = get_client_ip(request)
    allowed, retry_after = check_rate_limit("chat_rating_ip", client_ip, max_requests=60, window_seconds=60)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Terlalu banyak permintaan penilaian. Coba lagi dalam {retry_after} detik."
        )

    if not db:
        raise HTTPException(status_code=500, detail="Database belum terhubung.")

    clean_rating = (
        req.rating.strip().lower()
        if isinstance(req.rating, str) and req.rating.strip()
        else None
    )
    if clean_rating not in (None, "up", "down"):
        raise HTTPException(status_code=400, detail="Nilai rating harus 'up', 'down', atau kosong.")

    msg = db.query(ChatMessage).filter(ChatMessage.id == message_id).first()
    if not msg:
        raise HTTPException(status_code=404, detail="Pesan tidak ditemukan.")

    if msg.sender != "assistant":
        raise HTTPException(status_code=400, detail="Hanya jawaban asisten yang dapat diberi rating.")

    conv = db.query(Conversation).filter(Conversation.id == msg.conversation_id).first()
    if not conv or conv.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Tidak memiliki akses untuk menilai pesan ini.")

    msg.rating = clean_rating
    msg.rating_note = (
        req.note.strip()
        if (req.note and req.note.strip() and clean_rating)
        else None
    )
    db.commit()

    return {
        "status": "success",
        "message_id": msg.id,
        "rating": msg.rating,
        "rating_note": msg.rating_note,
    }


@router.get("/ratings/summary")
def get_rating_summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Mengambil rekapitulasi rating kepuasan jawaban AI milik pengguna (untuk evaluasi UAT skripsi)."""
    if not db:
        raise HTTPException(status_code=500, detail="Database belum terhubung.")

    rows = (
        db.query(ChatMessage.rating)
        .join(Conversation, Conversation.id == ChatMessage.conversation_id)
        .filter(
            Conversation.user_id == current_user.id,
            ChatMessage.sender == "assistant",
            ChatMessage.rating.in_(["up", "down"]),
        )
        .all()
    )
    up_count = sum(1 for (r,) in rows if r == "up")
    down_count = sum(1 for (r,) in rows if r == "down")
    total = up_count + down_count

    return {
        "status": "success",
        "total_rated": total,
        "thumbs_up": up_count,
        "thumbs_down": down_count,
        "satisfaction_rate_percent": round((up_count / total) * 100, 1) if total > 0 else 0.0,
    }


@router.post("/compare")
def compare_rag_vs_baseline(req: CompareRequest, request: Request = None):
    """Endpoint untuk membandingkan langsung jawaban SBERT RAG vs Raw LLM."""
    client_ip = get_client_ip(request)
    allowed, retry_after = check_rate_limit("chat_compare_ip", client_ip, max_requests=15, window_seconds=300)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Terlalu banyak permintaan perbandingan. Coba lagi dalam {retry_after} detik."
        )

    if not req.query.strip():
        raise HTTPException(status_code=400, detail="Pertanyaan tidak boleh kosong.")

    from app.services.evaluation_service import evaluation_service
    return evaluation_service.run_generation_comparison(req.query.strip())

@router.get("/suggestions")
async def get_quick_prompt_suggestions():
    """Mengembalikan daftar rekomendasi pertanyaan awal seputar Budaya Zapin."""
    return {
        "suggestions": [
            {
                "title": "Filosofi Gerak Tahto",
                "query": "Apa makna filosofis dan fungsi dari gerak Tahto pada tari Zapin Melayu?",
                "category": "Ragam Gerak"
            },
            {
                "title": "Alat Musik Pengiring",
                "query": "Sebutkan alat musik tradisional utama yang mengiringi tari Zapin dan perannya!",
                "category": "Musik & Iringan"
            },
            {
                "title": "Sejarah & Akulturasi",
                "query": "Bagaimana sejarah masuknya tari Zapin dari Hadramaut ke Kepulauan Riau dan Nusantara?",
                "category": "Sejarah"
            },
            {
                "title": "Etika & Tata Busana",
                "query": "Bagaimana etika busana Melayu (seperti Teluk Belanga dan Songket) dalam pementasan Zapin?",
                "category": "Busana & Etika"
            },
            {
                "title": "Gerak Pecah & Sembah",
                "query": "Jelaskan dinamika langkah pada gerak Pecah dan gerak Sembah dalam Zapin Tradisi!",
                "category": "Ragam Gerak"
            }
        ]
    }
