#!/usr/bin/env python3
import json
import os
import smtplib
import ssl
import sys
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText


def fail(message: str, code: int = 1):
    print(json.dumps({"ok": False, "error": message}, ensure_ascii=False))
    sys.exit(code)


def read_payload():
    raw = sys.stdin.read()
    if not raw:
        fail("empty payload")
    try:
        return json.loads(raw)
    except Exception:
        fail("invalid JSON payload")


def main():
    payload = read_payload()
    to_addr = str(payload.get("to", "")).strip()
    subject = str(payload.get("subject", "")).strip()
    html = str(payload.get("html", "")).strip()

    if not to_addr or not subject or not html:
        fail("missing to/subject/html")

    server = os.getenv("MAIL_SERVER", "").strip()
    port = int(os.getenv("MAIL_PORT", "587").strip() or "587")
    use_tls = os.getenv("MAIL_USE_TLS", "true").strip().lower() in ("1", "true", "yes")
    username = os.getenv("MAIL_USERNAME", "").strip()
    password = os.getenv("MAIL_PASSWORD", "").strip()
    sender = os.getenv("MAIL_SENDER", username).strip() or username

    if not all([server, username, password]):
        fail("mail env not configured")

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = sender
    msg["To"] = to_addr
    msg.attach(MIMEText(html, "html", "utf-8"))

    try:
        if use_tls:
            context = ssl.create_default_context()
            with smtplib.SMTP(server, port, timeout=20) as smtp:
                smtp.ehlo()
                smtp.starttls(context=context)
                smtp.ehlo()
                smtp.login(username, password)
                smtp.sendmail(username, [to_addr], msg.as_string())
        else:
            with smtplib.SMTP_SSL(server, port, timeout=20) as smtp:
                smtp.login(username, password)
                smtp.sendmail(username, [to_addr], msg.as_string())
    except Exception as exc:
        fail(f"smtp error: {exc}")

    print(json.dumps({"ok": True}, ensure_ascii=False))


if __name__ == "__main__":
    main()
