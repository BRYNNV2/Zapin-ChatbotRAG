import uuid
import json
from datetime import datetime
from sqlalchemy import Column, String, Text, DateTime, ForeignKey, JSON
from sqlalchemy.orm import relationship
from app.db.session import Base

class User(Base):
    __tablename__ = "users"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    username = Column(String(50), unique=True, index=True, nullable=False)
    email = Column(String(100), unique=True, index=True, nullable=False)
    phone = Column(String(30), unique=True, index=True, nullable=True)
    full_name = Column(String(100), nullable=True)
    avatar_url = Column(Text, nullable=True)
    password_hash = Column(String(255), nullable=False)
    role = Column(String(60), default="Peneliti / Mahasiswa Budaya")
    session_token = Column(String(64), index=True, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    # Relasi percakapan
    conversations = relationship("Conversation", back_populates="user", cascade="all, delete-orphan")

    def to_dict(self):
        return {
            "id": self.id,
            "username": self.username,
            "email": self.email,
            "phone": self.phone,
            "full_name": self.full_name or self.username,
            "avatar_url": self.avatar_url,
            "role": self.role,
            "created_at": self.created_at.isoformat() if self.created_at else None
        }

class Conversation(Base):
    __tablename__ = "conversations"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    title = Column(String(200), default="Obrolan Baru")
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relasi
    user = relationship("User", back_populates="conversations")
    messages = relationship("ChatMessage", back_populates="conversation", cascade="all, delete-orphan", order_by="ChatMessage.created_at")

    def to_dict(self, include_messages=False, message_count=None):
        resolved_count = (
            message_count
            if message_count is not None
            else (len(self.messages) if self.messages else 0)
        )
        data = {
            "id": self.id,
            "user_id": self.user_id,
            "title": self.title,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
            "message_count": resolved_count
        }
        if include_messages and self.messages:
            data["messages"] = [m.to_dict() for m in self.messages]
        return data

class ChatMessage(Base):
    __tablename__ = "chat_messages"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    conversation_id = Column(String(36), ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False, index=True)
    sender = Column(String(20), nullable=False)  # "user" atau "assistant"
    text = Column(Text, nullable=False)
    sources = Column(JSON, nullable=True)  # Menyimpan array sumber naskah & validasi pakar
    rating = Column(String(10), nullable=True)  # "up", "down", atau None
    rating_note = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    conversation = relationship("Conversation", back_populates="messages")

    def to_dict(self):
        parsed_sources = self.sources
        if isinstance(parsed_sources, str):
            try:
                parsed_sources = json.loads(parsed_sources)
            except Exception:
                parsed_sources = []
        elif not isinstance(parsed_sources, list):
            parsed_sources = []

        return {
            "id": self.id,
            "conversation_id": self.conversation_id,
            "sender": self.sender,
            "text": self.text,
            "sources": parsed_sources,
            "rating": self.rating,
            "rating_note": self.rating_note,
            "created_at": self.created_at.isoformat() if self.created_at else None
        }
