from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from app.core.config import settings
from app.api.routes_chat import router as chat_router
from app.api.routes_dataset import router as dataset_router
from app.api.routes_evaluation import router as evaluation_router
from app.api.routes_auth import router as auth_router
from app.api.routes_sessions import router as sessions_router
from app.services.vector_store import vector_store

@asynccontextmanager
async def lifespan(app: FastAPI):
    """Lifespan handler: Menginisialisasi data dasar saat server dijalankan."""
    print("================================================================")
    print("   AI Cultural Assistant Budaya Zapin (RAG + Sentence-BERT)     ")
    print("================================================================")
    print(f"Model SBERT        : {settings.SBERT_MODEL_NAME}")
    print(f"Total Chunks Aktif : {len(vector_store.documents)}")
    
    # Inisialisasi tabel database PostgreSQL (Neon)
    try:
        from app.db.session import init_db
        init_db()
    except Exception as db_e:
        print(f"[Startup] Peringatan koneksi database: {db_e}")

    # Pre-load model Sentence-BERT saat startup agar pertanyaan pertama tidak mengalami cold-start lama
    try:
        from app.services.embedding_service import embedding_service
        embedding_service.get_model()
    except Exception as emb_e:
        print(f"[Startup] Peringatan pre-load Sentence-BERT: {emb_e}")

    # Jika vector store masih kosong, otomatis seed materi dasar agar langsung bisa dipakai demo
    if len(vector_store.documents) == 0:
        print("[Startup] Pangkalan data kosong, melakukan inisialisasi starter dataset Zapin...")
        from app.api.routes_dataset import seed_starter_zapin_knowledge
        await seed_starter_zapin_knowledge()

    yield
    print("[Shutdown] Mematikan layanan AI Cultural Assistant.")

app = FastAPI(
    title=settings.PROJECT_NAME,
    description="Backend API Sistem AI Cultural Assistant Budaya Zapin berbasis RAG Dense Semantic Retrieval (Sentence-BERT) untuk Skripsi.",
    version="1.0.0",
    lifespan=lifespan
)

# Konfigurasi CORS eksplisit agar frontend React dapat berkomunikasi dengan aman
allowed_origins = [
    origin.strip()
    for origin in (settings.ALLOWED_ORIGINS or "").split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault(
        "Permissions-Policy",
        "geolocation=(), microphone=(), camera=()"
    )
    if request.url.path.startswith(f"{settings.API_V1_STR}/auth"):
        response.headers.setdefault("Cache-Control", "no-store, no-cache, must-revalidate")
        response.headers.setdefault("Pragma", "no-cache")
    return response

# Daftarkan Router
app.include_router(chat_router, prefix=settings.API_V1_STR)
app.include_router(dataset_router, prefix=settings.API_V1_STR)
app.include_router(evaluation_router, prefix=settings.API_V1_STR)
app.include_router(auth_router, prefix=settings.API_V1_STR)
app.include_router(sessions_router, prefix=settings.API_V1_STR)

@app.get("/")
async def root():
    return {
        "status": "online",
        "service": settings.PROJECT_NAME,
        "active_chunks": len(vector_store.documents),
        "docs_url": "/docs",
        "message": "AI Cultural Assistant Zapin API siap melayani kueri dan eksperimen skripsi."
    }
