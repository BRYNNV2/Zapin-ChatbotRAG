import React, { useState, useEffect, useRef } from 'react';
import { X, ZoomIn, ZoomOut, RotateCw, RotateCcw, Check } from 'lucide-react';

const STAGE_SIZE = 280;
const OUTPUT_SIZE = 256;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

export default function AvatarCropModal({
  imageSrc,
  onCancel,
  onConfirm,
  isSaving = false
}) {
  const [imgSize, setImgSize] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const imgRef = useRef(null);
  const stageRef = useRef(null);
  const dragStartRef = useRef({ pointerX: 0, pointerY: 0, offsetX: 0, offsetY: 0 });

  useEffect(() => {
    if (imageSrc) {
      setImgSize({ width: 0, height: 0 });
      setZoom(1);
      setRotation(0);
      setOffset({ x: 0, y: 0 });
      setIsDragging(false);
    }
  }, [imageSrc]);

  const getEffectiveDimensions = (rot = rotation, size = imgSize) => {
    if (rot % 180 === 0) {
      return { effW: size.width, effH: size.height };
    }
    return { effW: size.height, effH: size.width };
  };

  const getBaseScale = (rot = rotation, size = imgSize) => {
    const { effW, effH } = getEffectiveDimensions(rot, size);
    if (!effW || !effH) return 1;
    return Math.max(STAGE_SIZE / effW, STAGE_SIZE / effH);
  };

  const clampOffset = (x, y, nextZoom = zoom, nextRot = rotation, size = imgSize) => {
    const { effW, effH } = getEffectiveDimensions(nextRot, size);
    if (!effW || !effH) return { x: 0, y: 0 };
    const nextBaseScale = getBaseScale(nextRot, size);
    const maxX = Math.max(0, (effW * nextBaseScale * nextZoom - STAGE_SIZE) / 2);
    const maxY = Math.max(0, (effH * nextBaseScale * nextZoom - STAGE_SIZE) / 2);
    return {
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y))
    };
  };

  useEffect(() => {
    if (!imageSrc) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (!isSaving && onCancel) onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [imageSrc, isSaving, onCancel]);

  useEffect(() => {
    const stageEl = stageRef.current;
    if (!imageSrc || !stageEl) return;

    const handleWheel = (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.12 : -0.12;
      setZoom((prevZoom) => {
        const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number((prevZoom + delta).toFixed(2))));
        setOffset((prevOffset) => clampOffset(prevOffset.x, prevOffset.y, nextZoom));
        return nextZoom;
      });
    };

    stageEl.addEventListener('wheel', handleWheel, { passive: false });
    return () => stageEl.removeEventListener('wheel', handleWheel);
  }, [imageSrc, imgSize, rotation]);

  if (!imageSrc) return null;

  const baseScale = getBaseScale();

  const handleImageLoad = (e) => {
    const { naturalWidth, naturalHeight } = e.currentTarget;
    setImgSize({ width: naturalWidth, height: naturalHeight });
    setOffset({ x: 0, y: 0 });
  };

  const handlePointerDown = (e) => {
    if (isSaving || !imgSize.width) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    dragStartRef.current = {
      pointerX: e.clientX,
      pointerY: e.clientY,
      offsetX: offset.x,
      offsetY: offset.y
    };
  };

  const handlePointerMove = (e) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStartRef.current.pointerX;
    const dy = e.clientY - dragStartRef.current.pointerY;
    setOffset(
      clampOffset(dragStartRef.current.offsetX + dx, dragStartRef.current.offsetY + dy)
    );
  };

  const handlePointerUp = (e) => {
    if (!isDragging) return;
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
  };

  const handleZoomChange = (nextVal) => {
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(nextVal)));
    setZoom(nextZoom);
    setOffset((prev) => clampOffset(prev.x, prev.y, nextZoom));
  };

  const handleRotate = () => {
    const nextRot = (rotation + 90) % 360;
    setRotation(nextRot);
    setOffset({ x: 0, y: 0 });
  };

  const handleReset = () => {
    setZoom(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
  };

  const handleSave = () => {
    const imgEl = imgRef.current;
    if (!imgEl || !imgEl.naturalWidth || isSaving) return;

    const canvas = document.createElement('canvas');
    canvas.width = OUTPUT_SIZE;
    canvas.height = OUTPUT_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const ratio = OUTPUT_SIZE / STAGE_SIZE;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, OUTPUT_SIZE, OUTPUT_SIZE);
    ctx.translate(OUTPUT_SIZE / 2 + offset.x * ratio, OUTPUT_SIZE / 2 + offset.y * ratio);
    ctx.rotate((rotation * Math.PI) / 180);
    const finalScale = baseScale * zoom * ratio;
    ctx.scale(finalScale, finalScale);
    ctx.drawImage(imgEl, -imgEl.naturalWidth / 2, -imgEl.naturalHeight / 2);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    if (onConfirm) onConfirm(dataUrl);
  };

  return (
    <div
      className="avatar-crop-backdrop animate-fade-in"
      onClick={() => {
        if (!isSaving && onCancel) onCancel();
      }}
    >
      <div
        className="avatar-crop-card animate-scale-up"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Sesuaikan Foto Profil"
      >
        <div className="avatar-crop-header">
          <h3>Sesuaikan Foto Profil</h3>
          <button
            type="button"
            className="avatar-crop-close-btn"
            onClick={onCancel}
            disabled={isSaving}
            aria-label="Tutup"
          >
            <X size={17} />
          </button>
        </div>

        <div className="avatar-crop-body">
          <div
            ref={stageRef}
            className={`avatar-crop-stage ${isDragging ? 'dragging' : ''}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          >
            <img
              ref={imgRef}
              src={imageSrc}
              alt="Pratinjau crop foto profil"
              onLoad={handleImageLoad}
              draggable={false}
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                width: imgSize.width ? `${imgSize.width}px` : 'auto',
                height: imgSize.height ? `${imgSize.height}px` : 'auto',
                maxWidth: 'none',
                maxHeight: 'none',
                userSelect: 'none',
                pointerEvents: 'none',
                opacity: imgSize.width ? 1 : 0,
                transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px)) rotate(${rotation}deg) scale(${baseScale * zoom})`,
                transformOrigin: 'center center'
              }}
            />
            <div className="avatar-crop-mask" />
          </div>

          <p className="avatar-crop-hint">
            Geser foto untuk mengatur posisi atau perbesar dengan slider
          </p>

          <div className="avatar-crop-controls">
            <div className="avatar-crop-slider-row">
              <button
                type="button"
                className="avatar-crop-zoom-btn"
                onClick={() => handleZoomChange(zoom - 0.15)}
                disabled={isSaving || zoom <= MIN_ZOOM}
                title="Perkecil"
                aria-label="Perkecil"
              >
                <ZoomOut size={15} />
              </button>
              <input
                type="range"
                className="avatar-crop-slider"
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step="0.01"
                value={zoom}
                disabled={isSaving}
                onChange={(e) => handleZoomChange(e.target.value)}
                aria-label="Zoom foto profil"
              />
              <button
                type="button"
                className="avatar-crop-zoom-btn"
                onClick={() => handleZoomChange(zoom + 0.15)}
                disabled={isSaving || zoom >= MAX_ZOOM}
                title="Perbesar"
                aria-label="Perbesar"
              >
                <ZoomIn size={15} />
              </button>
            </div>

            <div className="avatar-crop-tool-row">
              <button
                type="button"
                className="avatar-crop-tool-btn"
                onClick={handleRotate}
                disabled={isSaving}
              >
                <RotateCw size={14} />
                <span>Putar 90°</span>
              </button>
              <button
                type="button"
                className="avatar-crop-tool-btn"
                onClick={handleReset}
                disabled={isSaving}
              >
                <RotateCcw size={14} />
                <span>Reset</span>
              </button>
            </div>
          </div>
        </div>

        <div className="avatar-crop-footer">
          <button
            type="button"
            className="account-confirm-cancel-btn"
            onClick={onCancel}
            disabled={isSaving}
          >
            Batal
          </button>
          <button
            type="button"
            className="avatar-crop-save-btn"
            onClick={handleSave}
            disabled={isSaving || !imgSize.width}
          >
            <Check size={14} />
            <span>{isSaving ? 'Menyimpan...' : 'Simpan Foto'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
