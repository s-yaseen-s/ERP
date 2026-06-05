# backend/app/email.py
"""
Fire-and-forget email notifications via SMTP.
Configure SMTP_HOST, SMTP_USER, SMTP_PASSWORD, NOTIFY_TO_EMAILS in .env.
If SMTP_HOST is empty, all notification calls are silent no-ops.
"""
import asyncio
import smtplib
import logging
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

from app.config import settings

logger = logging.getLogger(__name__)


def _send(subject: str, body_html: str, recipients: list[str]) -> None:
    if not settings.smtp_host or not recipients:
        return
    try:
        msg = MIMEMultipart("alternative")
        msg["Subject"] = f"[ERP] {subject}"
        msg["From"] = settings.smtp_from or settings.smtp_user
        msg["To"] = ", ".join(recipients)
        msg.attach(MIMEText(body_html, "html"))
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as smtp:
            if settings.smtp_tls:
                smtp.starttls()
            if settings.smtp_user:
                smtp.login(settings.smtp_user, settings.smtp_password)
            smtp.sendmail(msg["From"], recipients, msg.as_string())
        logger.info("Email sent: %s → %s", subject, recipients)
    except Exception as exc:
        logger.warning("Email failed (%s): %s", subject, exc)


def _fire(subject: str, body_html: str, recipients: list[str] | None = None) -> None:
    """Schedule a background email — never blocks, never raises."""
    to = recipients or settings.notify_to_emails
    if not to:
        return
    try:
        loop = asyncio.get_running_loop()
        loop.run_in_executor(None, _send, subject, body_html, to)
    except RuntimeError:
        _send(subject, body_html, to)


def notify_production_order_pending(
    order_number: str, product_name: str, quantity: float, requested_by: str
) -> None:
    _fire(
        f"Production order {order_number} awaiting approval",
        f"""
        <p>A new production order requires your approval.</p>
        <table style="border-collapse:collapse;font-family:sans-serif;font-size:14px;margin:16px 0">
          <tr><td style="padding:4px 16px 4px 0;color:#6b7280">Order</td><td><b>{order_number}</b></td></tr>
          <tr><td style="padding:4px 16px 4px 0;color:#6b7280">Product</td><td>{product_name}</td></tr>
          <tr><td style="padding:4px 16px 4px 0;color:#6b7280">Quantity</td><td>{quantity}</td></tr>
          <tr><td style="padding:4px 16px 4px 0;color:#6b7280">Requested by</td><td>{requested_by}</td></tr>
        </table>
        <p>Log in to the ERP system to approve or reject this order.</p>
        """,
    )


def notify_low_stock(product_name: str, sku: str, on_hand: float, min_level: float) -> None:
    _fire(
        f"Low stock: {sku} — {product_name}",
        f"""
        <p>Stock has fallen below the minimum level.</p>
        <table style="border-collapse:collapse;font-family:sans-serif;font-size:14px;margin:16px 0">
          <tr><td style="padding:4px 16px 4px 0;color:#6b7280">Product</td><td><b>{product_name}</b></td></tr>
          <tr><td style="padding:4px 16px 4px 0;color:#6b7280">SKU</td><td><code>{sku}</code></td></tr>
          <tr><td style="padding:4px 16px 4px 0;color:#6b7280">On hand</td>
              <td style="color:#dc2626;font-weight:700">{on_hand:.2f}</td></tr>
          <tr><td style="padding:4px 16px 4px 0;color:#6b7280">Minimum</td><td>{min_level:.2f}</td></tr>
        </table>
        <p>Log in to the ERP system to review stock levels and trigger a production or purchase order.</p>
        """,
    )
