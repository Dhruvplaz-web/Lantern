"""Makes the key pair for guardian push alerts. Put the output in the server's environment
(never in the app or in git):

    python scripts/make_vapid_keys.py
"""
import base64

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec


def b64url(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def main():
    key = ec.generate_private_key(ec.SECP256R1())
    private = key.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    public = key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    print(f"LANTERN_VAPID_PUBLIC_KEY={b64url(public)}")
    print(f"LANTERN_VAPID_PRIVATE_KEY={b64url(private)}")
    print("LANTERN_VAPID_SUBJECT=mailto:you@example.com   # your contact email")


if __name__ == "__main__":
    main()
