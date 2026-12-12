import os
import smtplib
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Tuple
from dotenv import load_dotenv
from app.core.config import settings


class EmailService:
    """Service pengiriman kode OTP autentikasi melalui Gmail / SMTP."""

    @staticmethod
    def _get_smtp_config() -> Tuple[str, int, str, str, str]:
        env_path = settings.BASE_DIR / ".env"
        if env_path.exists():
            load_dotenv(env_path, override=True)

        host = (os.getenv("SMTP_HOST", "") or settings.SMTP_HOST or "smtp.gmail.com").strip()
        port_raw = (os.getenv("SMTP_PORT", "") or str(settings.SMTP_PORT or 587)).strip()
        try:
            port = int(port_raw)
        except ValueError:
            port = 587
        email_addr = (os.getenv("SMTP_EMAIL", "") or settings.SMTP_EMAIL or "").strip()
        app_password = (os.getenv("SMTP_APP_PASSWORD", "") or settings.SMTP_APP_PASSWORD or "").replace(" ", "").strip()
        from_name = (os.getenv("SMTP_FROM_NAME", "") or settings.SMTP_FROM_NAME or "ZapinAI Cultural Assistant").strip()
        return host, port, email_addr, app_password, from_name

    def is_configured(self) -> bool:
        _, _, email_addr, app_password, _ = self._get_smtp_config()
        return bool(email_addr and app_password)

    def send_otp_email(
        self,
        to_email: str,
        otp_code: str,
        mode: str = "login",
        expire_minutes: int = 5
    ) -> Tuple[bool, str]:
        """Mengirim kode OTP 6 digit ke email tujuan. Mengembalikan (sent_via_smtp, delivery_mode)."""
        host, port, email_addr, app_password, from_name = self._get_smtp_config()

        if not email_addr or not app_password:
            print(
                f"[EmailService][DEV] Kode OTP untuk {to_email}: {otp_code} "
                f"(mode={mode}, berlaku {expire_minutes} menit)"
            )
            return False, "dev_console"

        mode_labels = {
            "register": "pendaftaran akun baru",
            "reset": "mengatur ulang kata sandi akun",
        }
        action_label = mode_labels.get((mode or "").strip().lower(), "masuk ke akun")
        subject = f"{otp_code} adalah kode verifikasi ZapinAI Anda"

        plain_body = (
            f"ZapinAI Cultural Assistant\n\n"
            f"Gunakan kode OTP berikut untuk {action_label}:\n\n"
            f"    {otp_code}\n\n"
            f"Kode ini berlaku selama {expire_minutes} menit.\n"
            f"Jangan bagikan kode ini kepada siapa pun demi keamanan akun Anda.\n"
        )

        html_body = f"""<!DOCTYPE html>
<html lang="id">
  <body style="margin:0;padding:24px;background:#f4f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111827;">
    <div style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;padding:28px 24px;">
      <div style="font-size:18px;font-weight:700;letter-spacing:0.4px;color:#0d0d0d;margin-bottom:6px;">
        ZapinAI Cultural Assistant
      </div>
      <p style="margin:0 0 18px 0;font-size:14px;line-height:1.55;color:#4b5563;">
        Gunakan kode verifikasi 6 digit berikut untuk {action_label} Anda:
      </p>
      <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:16px;text-align:center;margin-bottom:18px;">
        <span style="font-size:28px;font-weight:700;letter-spacing:8px;color:#0d0d0d;">{otp_code}</span>
      </div>
      <p style="margin:0 0 8px 0;font-size:13px;line-height:1.5;color:#4b5563;">
        Kode ini berlaku selama <strong>{expire_minutes} menit</strong>.
      </p>
      <p style="margin:0;font-size:12px;line-height:1.5;color:#6b7280;">
        Demi keamanan akun Anda, jangan bagikan kode ini kepada siapa pun.
      </p>
    </div>
  </body>
</html>"""

        msg = MIMEMultipart("alternative")
        msg["Subject"] = subject
        msg["From"] = f"{from_name} <{email_addr}>"
        msg["To"] = to_email
        msg.attach(MIMEText(plain_body, "plain", "utf-8"))
        msg.attach(MIMEText(html_body, "html", "utf-8"))

        try:
            if port == 465:
                with smtplib.SMTP_SSL(host, port, timeout=15) as server:
                    server.login(email_addr, app_password)
                    server.sendmail(email_addr, [to_email], msg.as_string())
            else:
                with smtplib.SMTP(host, port, timeout=15) as server:
                    server.ehlo()
                    server.starttls()
                    server.ehlo()
                    server.login(email_addr, app_password)
                    server.sendmail(email_addr, [to_email], msg.as_string())
            return True, "email"
        except Exception as exc:
            raise RuntimeError(f"Gagal mengirim email OTP via SMTP: {exc}") from exc


email_service = EmailService()
