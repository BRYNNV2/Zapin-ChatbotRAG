import hmac
import re
from pathlib import Path
from typing import Optional
from fastapi import APIRouter, Depends, Header, UploadFile, File, Form, HTTPException, status
from app.core.config import settings
from app.db.models import User
from app.api.routes_auth import get_current_user_optional
from app.services.document_loader import document_loader
from app.services.chunking_service import chunking_service
from app.services.embedding_service import embedding_service
from app.services.vector_store import vector_store

router = APIRouter(prefix="/dataset", tags=["Dataset & Ingestion"])


def require_dataset_admin(
    x_admin_key: Optional[str] = Header(None, alias="X-Admin-Key"),
    current_user: Optional[User] = Depends(get_current_user_optional),
):
    """Melindungi endpoint mutasi dataset menggunakan X-Admin-Key atau akun admin."""
    configured_key = (settings.ADMIN_API_KEY or "").strip()
    if configured_key and x_admin_key and hmac.compare_digest(x_admin_key.strip(), configured_key):
        return {"auth_type": "admin_key"}

    if current_user and "admin" in (current_user.role or "").lower():
        return {"auth_type": "admin_user", "user_id": current_user.id}

    if not x_admin_key and not current_user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Autentikasi admin diperlukan untuk mengelola dataset pengetahuan."
        )

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Akses ditolak. Hanya administrator dataset yang dapat melakukan tindakan ini."
    )

@router.get("/documents")
async def get_indexed_documents():
    """Mendapatkan daftar dokumen dan status metadata yang telah tersimpan di Vector Store."""
    indexed_files = vector_store.get_indexed_files()
    return {
        "total_documents": len(indexed_files),
        "total_chunks": len(vector_store.documents),
        "documents": indexed_files
    }

@router.post("/upload")
async def upload_document(
    file: UploadFile = File(...),
    validator_name: Optional[str] = Form(None),
    category: Optional[str] = Form("Umum Budaya Zapin"),
    _admin: dict = Depends(require_dataset_admin),
):
    """Mengunggah file (PDF, DOCX, TXT) dokumen Zapin, mengekstrak teks,
    memecah menjadi chunk semantik, menghasilkan embedding Sentence-BERT, dan menyimpannya di Vector DB.
    """
    raw_name = Path(file.filename or "").name
    if not raw_name or raw_name in (".", ".."):
        raise HTTPException(status_code=400, detail="Nama file tidak valid.")

    safe_name = re.sub(r"[^A-Za-z0-9._\-\s]", "_", raw_name).strip()
    if not safe_name or safe_name in (".", ".."):
        raise HTTPException(status_code=400, detail="Nama file tidak valid.")

    allowed_exts = [".pdf", ".docx", ".doc", ".txt", ".md"]
    file_ext = Path(safe_name).suffix.lower()

    if file_ext not in allowed_exts:
        raise HTTPException(
            status_code=400,
            detail=f"Format file '{file_ext}' tidak didukung. Harap unggah format {', '.join(allowed_exts)}."
        )

    # Simpan file ke folder raw_documents dengan verifikasi batas direktori & ukuran maksimum
    raw_dir = settings.RAW_DOCS_DIR.resolve()
    raw_dir.mkdir(parents=True, exist_ok=True)
    saved_file_path = (raw_dir / safe_name).resolve()
    if saved_file_path.parent != raw_dir:
        raise HTTPException(status_code=400, detail="Nama file tidak valid.")

    max_bytes = max(1, int(settings.MAX_UPLOAD_SIZE_MB)) * 1024 * 1024
    total_bytes = 0
    try:
        with open(saved_file_path, "wb") as buffer:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > max_bytes:
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail=f"Ukuran file melebihi batas maksimum {settings.MAX_UPLOAD_SIZE_MB} MB."
                    )
                buffer.write(chunk)
    except HTTPException:
        saved_file_path.unlink(missing_ok=True)
        raise
    except Exception as e:
        saved_file_path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail=f"Gagal menyimpan file: {e}")

    if total_bytes == 0:
        saved_file_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="File kosong tidak dapat diproses.")

    # 1. Ekstraksi dokumen per halaman
    try:
        pages = document_loader.load_document(saved_file_path)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Gagal mengekstrak teks dokumen: {e}")

    if not pages:
        raise HTTPException(status_code=400, detail="Tidak ada teks yang dapat diekstrak dari dokumen tersebut.")

    # 2. Chunking teks
    validator = validator_name.strip() if (validator_name and validator_name.strip()) else settings.DEFAULT_VALIDATOR
    chunks = chunking_service.process_pages(pages, validator_name=validator, default_category=category)

    if not chunks:
        raise HTTPException(status_code=400, detail="Gagal membagi dokumen menjadi potongan semantik.")

    # 3. Dense Embedding Sentence-BERT
    chunk_texts = [c["text"] for c in chunks]
    embeddings = embedding_service.encode_texts(chunk_texts)

    # 4. Simpan ke Vector Store (replace dokumen lama jika file bernama sama diunggah ulang)
    stats = vector_store.add_documents(chunks, embeddings, replace_document=safe_name)

    return {
        "status": "success",
        "message": f"Dokumen '{safe_name}' berhasil diindeks ke pangkalan data pengetahuan Zapin.",
        "file_name": safe_name,
        "total_pages": len(pages),
        "total_chunks_created": len(chunks),
        "replaced_chunks": stats["replaced"],
        "skipped_duplicates": stats["skipped_duplicates"],
        "total_chunks_in_store": stats["total_chunks"],
        "validator": validator
    }

@router.post("/seed_starter")
async def seed_starter_zapin_knowledge(_admin: dict = Depends(require_dataset_admin)):
    """Mengisi pangkalan data awal dengan materi referensi Budaya Zapin yang tervalidasi pakar."""
    sample_data = [
        {
            "text": (
                "Tari Zapin merupakan salah satu tarian rumpun Melayu yang sarat akan nilai Islam dan filosofi adab. "
                "Secara etimologi, kata 'Zapin' berakar dari bahasa Arab 'Zaffan' yang bermakna derap atau gerak langkah kaki yang cepat "
                "mengikuti ketukan tempo musik pengiring. Awal mulanya, kesenian ini dibawa oleh para pedagang dan da'i dari wilayah Hadramaut, "
                "Yaman, sekitar abad ke-16 menuju pesisir Selat Malaka dan Kepulauan Riau."
            ),
            "document_name": "Ensiklopedia_Tradisi_Zapin_Melayu.pdf",
            "page_number": 12,
            "total_pages": 150,
            "validator_name": "Prof. Dr. Budayawan Melayu & Pakar Zapin Riau",
            "cultural_category": "Sejarah & Nilai Filosofis"
        },
        {
            "text": (
                "Struktur ragam gerak Tari Zapin umumnya dimulai dengan gerak Tahto (atau Langkah Tahto). "
                "Gerak Tahto berfungsi sebagai ragam pembuka yang dilakukan dengan posisi tubuh merendah, langkah tenang, dan tatapan bersahaja. "
                "Makna filosofis dari gerak Tahto adalah perwujudan sikap rendah hati (tawadhu'), penghormatan kepada para penonton dan tetua, "
                "serta kepatuhan seorang hamba kepada Sang Pencipta sebelum melangkah ke dinamika kehidupan."
            ),
            "document_name": "Ragam_Koreografi_Zapin_Tradisional.pdf",
            "page_number": 34,
            "total_pages": 88,
            "validator_name": "Maestro Tari Tradisi Zapin Siak",
            "cultural_category": "Ragam & Struktur Gerak Zapin"
        },
        {
            "text": (
                "Setelah ragam Tahto, terdapat ragam gerak Pecah yang menandai perubahan tempo menjadi lebih dinamis dan lincah. "
                "Gerak Pecah melambangkan kelincahan akal, ketangkasan fisik, dan daya adaptasi masyarakat Melayu dalam menghadapi tantangan zaman. "
                "Di akhir tarian, penari melakukan ragam gerak Tahtim (atau Penutup) yang ditandai dengan gerak sujud sembah atau salam takzim, "
                "menegaskan bahwa segala perbuatan manusia harus ditutup dengan rasa syukur dan doa."
            ),
            "document_name": "Ragam_Koreografi_Zapin_Tradisional.pdf",
            "page_number": 48,
            "total_pages": 88,
            "validator_name": "Maestro Tari Tradisi Zapin Siak",
            "cultural_category": "Ragam & Struktur Gerak Zapin"
        },
        {
            "text": (
                "Musik pengiring utama tari Zapin terdiri atas instrumen Gambus dan Marwas. "
                "Gambus berfungsi sebagai pembawa melodi lagu-lagu Melayu bernuansa padang pasir dan syair nasehat, "
                "sedangkan Marwas adalah gendang kecil berkepala dua (double-headed drum) berjumlah 3 hingga 4 buah yang dipukul "
                "dengan pola ritmis sinkopasi yang sangat rapat dan bersemangat untuk memandu ketukan langkah kaki penari."
            ),
            "document_name": "Organologi_Instrumen_Musik_Melayu.pdf",
            "page_number": 21,
            "total_pages": 75,
            "validator_name": "Pakar Etnomusikologi Melayu",
            "cultural_category": "Musik & Iringan Tradisi"
        },
        {
            "text": (
                "Tata busana penari Zapin berpegang teguh pada etika kesopanan adat Melayu. "
                "Bagi penari pria, busana yang dikenakan adalah Baju Kurung Cekak Musang atau Teluk Belanga, "
                "dipadukan dengan celana panjang, kain Samping berbahan Songket tenun khas Melayu yang dilipat setinggi lutut, "
                "serta penutup kepala berupa Tanjak atau Songkok hitam yang melambangkan marwah dan kehormatan diri."
            ),
            "document_name": "Adat_dan_Tata_Busana_Melayu_Riau.pdf",
            "page_number": 56,
            "total_pages": 110,
            "validator_name": "Lembaga Adat Melayu (LAM) Riau",
            "cultural_category": "Busana, Etika & Adat"
        }
    ]

    import hashlib
    chunks = []
    for idx, item in enumerate(sample_data):
        id_raw = f"{item['document_name']}_p{item['page_number']}_seed_{idx}"
        chunk_id = hashlib.md5(id_raw.encode("utf-8")).hexdigest()[:12]
        chunks.append({
            "chunk_id": chunk_id,
            "text": item["text"],
            "document_name": item["document_name"],
            "page_number": item["page_number"],
            "total_pages": item["total_pages"],
            "validator_name": item["validator_name"],
            "cultural_category": item["cultural_category"],
            "char_count": len(item["text"])
        })

    chunk_texts = [c["text"] for c in chunks]
    embeddings = embedding_service.encode_texts(chunk_texts)
    stats = vector_store.add_documents(chunks, embeddings)

    return {
        "status": "success",
        "message": f"Berhasil memasukkan {stats['added']} modul pengetahuan dasar Budaya Zapin tervalidasi pakar.",
        "added_chunks": stats["added"],
        "skipped_duplicates": stats["skipped_duplicates"],
        "total_chunks": stats["total_chunks"]
    }

@router.post("/deduplicate")
async def deduplicate_documents(_admin: dict = Depends(require_dataset_admin)):
    """Membersihkan chunk duplikat pada pangkalan data vektor."""
    removed = vector_store.deduplicate()
    return {
        "status": "success",
        "removed_duplicates": removed,
        "total_chunks": len(vector_store.documents),
        "message": f"Berhasil membersihkan {removed} chunk duplikat."
    }

@router.post("/clear")
async def clear_all_documents(_admin: dict = Depends(require_dataset_admin)):
    """Mengosongkan seluruh pangkalan data vektor dan riwayat dokumen."""
    vector_store.clear()
    return {"status": "success", "message": "Pangkalan data pengetahuan berhasil dikosongkan."}
