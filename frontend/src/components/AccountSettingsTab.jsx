import React, { useState, useRef } from 'react';
import { Pencil, Check, X, Camera, Trash2, Crop } from 'lucide-react';
import AvatarCropModal from './AvatarCropModal';
import '../styles/account-settings.css';

const getInitials = (user) => {
  if (!user) return 'U';
  const name = (user.full_name || '').trim();
  if (name) {
    const parts = name.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  }
  const uname = (user.username || '').trim();
  if (uname) return uname.slice(0, 2).toUpperCase();
  return 'U';
};

export default function AccountSettingsTab({
  currentUser,
  authToken,
  onUserUpdated,
  onAccountDeleted
}) {
  const [editingField, setEditingField] = useState(null);
  const [draftValue, setDraftValue] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [cropImageSrc, setCropImageSrc] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type: 'error' | 'success', message: string }
  const fileInputRef = useRef(null);

  const initials = getInitials(currentUser);

  const displayName = currentUser.full_name || currentUser.username || 'Pengguna';
  const usernameHandle = currentUser.username ? `@${currentUser.username}` : '-';
  const userEmail = currentUser.email || '-';

  const editableRows = [
    {
      key: 'full_name',
      title: 'Nama',
      desc: 'Nama yang terkait dengan akun Anda',
      display: displayName,
      rawValue: currentUser.full_name || currentUser.username || '',
      inputType: 'text',
      placeholder: 'Masukkan nama lengkap'
    },
    {
      key: 'username',
      title: 'Nama pengguna',
      desc: 'Nama pengguna unik Anda di ZAPIN',
      display: usernameHandle,
      rawValue: currentUser.username || '',
      inputType: 'text',
      placeholder: 'Masukkan nama pengguna'
    },
    {
      key: 'email',
      title: 'Email',
      desc: 'Alamat email yang ditautkan ke akun Anda',
      display: userEmail,
      rawValue: currentUser.email || '',
      inputType: 'email',
      placeholder: 'Masukkan alamat email'
    }
  ];

  const startEdit = (row) => {
    setFeedback(null);
    setEditingField(row.key);
    setDraftValue(row.rawValue);
  };

  const cancelEdit = () => {
    setEditingField(null);
    setDraftValue('');
  };

  const handleSaveField = async (fieldKey) => {
    const trimmed = draftValue.trim();
    if (!trimmed) {
      setFeedback({ type: 'error', message: 'Nilai tidak boleh kosong.' });
      return;
    }

    if (!authToken) {
      setFeedback({ type: 'error', message: 'Token sesi tidak ditemukan. Silakan masuk ulang.' });
      return;
    }

    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('http://localhost:8000/api/auth/me', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`
        },
        body: JSON.stringify({ [fieldKey]: trimmed })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: 'error',
          message: data.detail || 'Gagal memperbarui detail akun.'
        });
        return;
      }

      if (data.user && onUserUpdated) {
        onUserUpdated(data.user);
      }
      setEditingField(null);
      setDraftValue('');
      setFeedback({ type: 'success', message: 'Detail akun berhasil diperbarui.' });
    } catch {
      setFeedback({
        type: 'error',
        message: 'Tidak dapat terhubung ke server backend.'
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleAvatarFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setFeedback({ type: 'error', message: 'Pilih file gambar berformat JPG, PNG, atau WebP.' });
      e.target.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setFeedback({ type: 'error', message: 'Ukuran file maksimal 5 MB.' });
      e.target.value = '';
      return;
    }

    setFeedback(null);
    const reader = new FileReader();
    reader.onerror = () => {
      setFeedback({ type: 'error', message: 'Gagal membaca file gambar.' });
    };
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCropImageSrc(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleConfirmCrop = async (croppedDataUrl) => {
    if (!authToken) {
      setFeedback({ type: 'error', message: 'Token sesi tidak ditemukan. Silakan masuk ulang.' });
      setCropImageSrc(null);
      return;
    }

    setIsUploadingAvatar(true);
    setFeedback(null);
    try {
      const res = await fetch('http://localhost:8000/api/auth/me', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`
        },
        body: JSON.stringify({ avatar_url: croppedDataUrl })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: 'error',
          message: data.detail || 'Gagal memperbarui foto profil.'
        });
        return;
      }

      if (data.user && onUserUpdated) {
        onUserUpdated(data.user);
      }
      setCropImageSrc(null);
      setFeedback({ type: 'success', message: 'Foto profil berhasil diperbarui.' });
    } catch {
      setFeedback({
        type: 'error',
        message: 'Tidak dapat terhubung ke server backend.'
      });
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!authToken) {
      setFeedback({ type: 'error', message: 'Token sesi tidak ditemukan. Silakan masuk ulang.' });
      return;
    }

    setIsUploadingAvatar(true);
    setFeedback(null);
    try {
      const res = await fetch('http://localhost:8000/api/auth/me', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`
        },
        body: JSON.stringify({ avatar_url: '' })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: 'error',
          message: data.detail || 'Gagal menghapus foto profil.'
        });
        return;
      }

      if (data.user && onUserUpdated) {
        onUserUpdated(data.user);
      }
      setFeedback({ type: 'success', message: 'Foto profil berhasil dihapus.' });
    } catch {
      setFeedback({
        type: 'error',
        message: 'Tidak dapat terhubung ke server backend.'
      });
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!authToken) {
      setFeedback({ type: 'error', message: 'Token sesi tidak ditemukan.' });
      return;
    }

    setIsDeleting(true);
    setFeedback(null);
    try {
      const res = await fetch('http://localhost:8000/api/auth/me', {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${authToken}`
        }
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: 'error',
          message: data.detail || 'Gagal menghapus akun.'
        });
        return;
      }

      if (onAccountDeleted) {
        onAccountDeleted();
      }
    } catch {
      setFeedback({
        type: 'error',
        message: 'Tidak dapat terhubung ke server backend.'
      });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="settings-modal-pane">
      <h2 className="settings-modal-heading">Akun</h2>
      <p className="settings-modal-subheading">Tinjau detail akun Anda</p>

      {feedback && (
        <div className={`account-feedback ${feedback.type}`}>{feedback.message}</div>
      )}

      <div className="settings-modal-section-label">Detail</div>

      <div className="settings-modal-detail-list">
        <div className="settings-modal-detail-row">
          <div className="settings-modal-row-left">
            <div className="settings-modal-row-title">Foto profil</div>
            <div className="settings-modal-row-desc">
              Foto yang ditampilkan pada profil dan bilah samping
            </div>
          </div>

          <div className="account-avatar-controls">
            {(() => {
              const canRecrop = Boolean(
                currentUser.avatar_url && currentUser.avatar_url.startsWith('data:image/')
              );
              return (
                <>
                  <div
                    className={`account-avatar-preview ${canRecrop ? 'editable' : ''}`}
                    onClick={() => {
                      if (canRecrop && !isUploadingAvatar) {
                        setFeedback(null);
                        setCropImageSrc(currentUser.avatar_url);
                      }
                    }}
                    title={canRecrop ? 'Klik untuk sesuaikan crop foto' : undefined}
                  >
                    {currentUser.avatar_url ? (
                      <img
                        src={currentUser.avatar_url}
                        alt={displayName}
                        className="user-avatar-img"
                      />
                    ) : (
                      <span>{initials}</span>
                    )}
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleAvatarFileChange}
                    style={{ display: 'none' }}
                  />

                  <button
                    type="button"
                    className="account-avatar-upload-btn"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploadingAvatar}
                  >
                    <Camera size={14} />
                    <span>
                      {isUploadingAvatar
                        ? 'Mengunggah...'
                        : currentUser.avatar_url
                        ? 'Ubah foto'
                        : 'Tambah foto'}
                    </span>
                  </button>

                  {canRecrop && (
                    <button
                      type="button"
                      className="account-avatar-upload-btn"
                      onClick={() => {
                        setFeedback(null);
                        setCropImageSrc(currentUser.avatar_url);
                      }}
                      disabled={isUploadingAvatar}
                      title="Sesuaikan posisi & crop foto"
                    >
                      <Crop size={14} />
                      <span>Edit</span>
                    </button>
                  )}

                  {currentUser.avatar_url && (
                    <button
                      type="button"
                      className="account-avatar-remove-btn"
                      onClick={handleRemoveAvatar}
                      disabled={isUploadingAvatar}
                      title="Hapus foto profil"
                      aria-label="Hapus foto profil"
                    >
                      <Trash2 size={14} />
                      <span>Hapus</span>
                    </button>
                  )}
                </>
              );
            })()}
          </div>
        </div>

        {editableRows.map((row) => {
          const isEditing = editingField === row.key;
          return (
            <div key={row.key} className="settings-modal-detail-row">
              <div className="settings-modal-row-left">
                <div className="settings-modal-row-title">{row.title}</div>
                <div className="settings-modal-row-desc">{row.desc}</div>
              </div>

              {isEditing ? (
                <div className="account-inline-editor">
                  <input
                    type={row.inputType}
                    className="account-inline-input"
                    value={draftValue}
                    placeholder={row.placeholder}
                    autoFocus
                    disabled={isSaving}
                    onChange={(e) => setDraftValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSaveField(row.key);
                      } else if (e.key === 'Escape') {
                        e.stopPropagation();
                        cancelEdit();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="account-inline-save"
                    onClick={() => handleSaveField(row.key)}
                    disabled={isSaving || !draftValue.trim()}
                    title="Simpan"
                    aria-label="Simpan"
                  >
                    <Check size={14} />
                  </button>
                  <button
                    type="button"
                    className="account-inline-cancel"
                    onClick={cancelEdit}
                    disabled={isSaving}
                    title="Batal"
                    aria-label="Batal"
                  >
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <div className="account-value-wrap">
                  <span className="settings-modal-row-value">{row.display}</span>
                  <button
                    type="button"
                    className="account-edit-btn"
                    onClick={() => startEdit(row)}
                    title={`Ubah ${row.title.toLowerCase()}`}
                    aria-label={`Ubah ${row.title.toLowerCase()}`}
                  >
                    <Pencil size={14} />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Seksi Hapus Akun sesuai tata letak referensi */}
      <div className="account-danger-section">
        <div className="account-danger-row">
          <div className="settings-modal-row-left">
            <div className="settings-modal-row-title">Hapus akun</div>
            <div className="settings-modal-row-desc">
              Hapus akun Anda beserta datanya secara permanen
            </div>
          </div>

          {!confirmDelete && (
            <button
              type="button"
              className="account-delete-pill-btn"
              onClick={() => {
                setFeedback(null);
                setConfirmDelete(true);
              }}
            >
              Hapus
            </button>
          )}
        </div>

        {confirmDelete && (
          <div className="account-delete-confirm animate-fade-in">
            <p className="account-delete-confirm-text">
              Tindakan ini akan menghapus akun dan seluruh riwayat percakapan Anda secara
              permanen dan tidak dapat dibatalkan.
            </p>
            <div className="account-delete-confirm-actions">
              <button
                type="button"
                className="account-confirm-cancel-btn"
                onClick={() => setConfirmDelete(false)}
                disabled={isDeleting}
              >
                Batal
              </button>
              <button
                type="button"
                className="account-confirm-delete-btn"
                onClick={handleDeleteAccount}
                disabled={isDeleting}
              >
                {isDeleting ? 'Menghapus...' : 'Ya, Hapus Permanen'}
              </button>
            </div>
          </div>
        )}
      </div>

      <AvatarCropModal
        imageSrc={cropImageSrc}
        isSaving={isUploadingAvatar}
        onCancel={() => setCropImageSrc(null)}
        onConfirm={handleConfirmCrop}
      />
    </div>
  );
}
