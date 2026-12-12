import uuid
from typing import List, Optional
from datetime import datetime
from fastapi import APIRouter, Depends, Header, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session, selectinload, joinedload
from app.db.session import get_db
from app.db.models import Conversation, ChatMessage, User
from app.api.routes_auth import (
    get_current_user_optional,
    get_current_user_id_optional,
    get_current_user,
)

router = APIRouter(prefix="/chat/sessions", tags=["Chat Sessions"])

class CreateSessionRequest(BaseModel):
    title: Optional[str] = "Obrolan Baru"

class UpdateSessionRequest(BaseModel):
    title: str

@router.get("")
def list_sessions(
    authorization: Optional[str] = Header(None),
    current_user_id: Optional[str] = Depends(get_current_user_id_optional),
    db: Session = Depends(get_db)
):
    """Mengambil daftar riwayat percakapan milik pengguna aktif dari PostgreSQL."""
    if authorization and authorization.strip() and not current_user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sesi login telah berakhir atau tidak valid. Silakan masuk kembali."
        )

    if not db:
        return {"status": "success", "sessions": []}

    # Jika mode tamu (belum login), kembalikan daftar kosong
    if not current_user_id:
        return {
            "status": "success",
            "total": 0,
            "sessions": []
        }

    rows = (
        db.query(Conversation, func.count(ChatMessage.id).label("message_count"))
        .outerjoin(ChatMessage, ChatMessage.conversation_id == Conversation.id)
        .filter(Conversation.user_id == current_user_id)
        .group_by(Conversation.id)
        .order_by(Conversation.updated_at.desc())
        .limit(50)
        .all()
    )

    serialized = [
        conv.to_dict(include_messages=False, message_count=int(msg_count or 0))
        for conv, msg_count in rows
    ]

    return {
        "status": "success",
        "total": len(serialized),
        "sessions": serialized
    }

@router.post("")
def create_session(
    req: CreateSessionRequest,
    authorization: Optional[str] = Header(None),
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    """Membuat thread percakapan baru di database PostgreSQL."""
    if authorization and authorization.strip() and not current_user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sesi login telah berakhir atau tidak valid. Silakan masuk kembali."
        )

    if not db:
        raise HTTPException(status_code=500, detail="Database belum terhubung.")

    # Jika belum login (tamu), kembalikan sesi sementara tanpa disimpan persisten ke DB
    if not current_user:
        return {
            "status": "success",
            "message": "Sesi sementara mode tamu.",
            "session": {
                "id": f"guest-{uuid.uuid4()}",
                "user_id": None,
                "title": req.title or "Obrolan Baru",
                "created_at": datetime.utcnow().isoformat(),
                "updated_at": datetime.utcnow().isoformat(),
                "message_count": 0
            }
        }

    new_session = Conversation(
        id=str(uuid.uuid4()),
        user_id=current_user.id,
        title=req.title or "Obrolan Baru",
        created_at=datetime.utcnow(),
        updated_at=datetime.utcnow()
    )
    db.add(new_session)
    db.commit()
    db.refresh(new_session)

    return {
        "status": "success",
        "message": "Sesi percakapan berhasil dibuat.",
        "session": new_session.to_dict(include_messages=False, message_count=0)
    }

@router.get("/export")
def export_all_sessions(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Mengekspor seluruh riwayat percakapan beserta pesan dan sitasi milik pengguna aktif."""
    if not db:
        raise HTTPException(status_code=500, detail="Database belum terhubung.")

    sessions = db.query(Conversation)\
        .options(selectinload(Conversation.messages))\
        .filter(Conversation.user_id == current_user.id)\
        .order_by(Conversation.updated_at.desc())\
        .all()

    return {
        "status": "success",
        "exported_at": datetime.utcnow().isoformat(),
        "user": current_user.to_dict(),
        "total_sessions": len(sessions),
        "sessions": [s.to_dict(include_messages=True) for s in sessions]
    }

@router.delete("/all")
def delete_all_sessions(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Menghapus seluruh riwayat percakapan milik pengguna aktif dari PostgreSQL."""
    if not db:
        raise HTTPException(status_code=500, detail="Database belum terhubung.")

    sessions = db.query(Conversation)\
        .filter(Conversation.user_id == current_user.id)\
        .all()

    deleted_count = len(sessions)
    for session in sessions:
        db.delete(session)
    db.commit()

    return {
        "status": "success",
        "deleted_sessions": deleted_count,
        "message": "Seluruh riwayat percakapan berhasil dihapus."
    }

@router.get("/{session_id}")
def get_session_detail(
    session_id: str,
    current_user_id: Optional[str] = Depends(get_current_user_id_optional),
    db: Session = Depends(get_db)
):
    """Mengambil riwayat lengkap pesan dan sitasi naskah dari sesi percakapan dalam 1 query JOIN."""
    if not db:
        raise HTTPException(status_code=500, detail="Database belum terhubung.")

    session = db.query(Conversation)\
        .options(joinedload(Conversation.messages))\
        .filter(Conversation.id == session_id)\
        .first()
    if not session:
        raise HTTPException(status_code=404, detail="Sesi percakapan tidak ditemukan.")

    # Cek hak akses jika sesi berpemilik
    if session.user_id:
        if not current_user_id:
            raise HTTPException(status_code=401, detail="Autentikasi diperlukan untuk mengakses sesi ini.")
        if session.user_id != current_user_id:
            raise HTTPException(status_code=403, detail="Tidak memiliki akses ke sesi ini.")

    return {
        "status": "success",
        "session": session.to_dict(include_messages=True)
    }

@router.put("/{session_id}")
def update_session(
    session_id: str,
    req: UpdateSessionRequest,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    """Memperbarui judul sesi percakapan."""
    if not db:
        raise HTTPException(status_code=500, detail="Database belum terhubung.")

    session = db.query(Conversation)\
        .options(selectinload(Conversation.messages))\
        .filter(Conversation.id == session_id)\
        .first()
    if not session:
        raise HTTPException(status_code=404, detail="Sesi percakapan tidak ditemukan.")

    if session.user_id:
        if not current_user:
            raise HTTPException(status_code=401, detail="Autentikasi diperlukan untuk mengubah sesi ini.")
        if session.user_id != current_user.id:
            raise HTTPException(status_code=403, detail="Tidak memiliki akses ke sesi ini.")

    session.title = req.title.strip() or session.title
    session.updated_at = datetime.utcnow()
    db.commit()

    return {
        "status": "success",
        "message": "Judul percakapan berhasil diperbarui.",
        "session": session.to_dict()
    }

@router.delete("/{session_id}")
def delete_session(
    session_id: str,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    """Menghapus sesi percakapan beserta seluruh pesan di dalamnya dari PostgreSQL."""
    if not db:
        raise HTTPException(status_code=500, detail="Database belum terhubung.")

    session = db.query(Conversation)\
        .options(selectinload(Conversation.messages))\
        .filter(Conversation.id == session_id)\
        .first()
    if not session:
        raise HTTPException(status_code=404, detail="Sesi percakapan tidak ditemukan.")

    if session.user_id:
        if not current_user:
            raise HTTPException(status_code=401, detail="Autentikasi diperlukan untuk menghapus sesi ini.")
        if session.user_id != current_user.id:
            raise HTTPException(status_code=403, detail="Tidak memiliki akses ke sesi ini.")

    db.delete(session)
    db.commit()

    return {
        "status": "success",
        "message": "Sesi percakapan berhasil dihapus."
    }
