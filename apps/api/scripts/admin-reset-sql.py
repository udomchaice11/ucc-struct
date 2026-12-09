"""Generate SQL for a Cloudflare D1 owner to reset an existing administrator."""
import argparse
import base64
import getpass
import hashlib
import os
import re
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("user_id", help="Existing administrator ID from the D1 users table")
    parser.add_argument("--output", type=Path, default=Path("admin-reset.sql"))
    args = parser.parse_args()
    if not re.fullmatch("[0-9a-f]{32}", args.user_id):
        parser.error("The user ID must be the 32-character ID from D1.")
    if not os.isatty(0):
        parser.error("Use a terminal to enter the password privately.")

    password = getpass.getpass("New password: ")
    confirmation = getpass.getpass("Confirm new password: ")
    if password != confirmation or not 10 <= len(password.encode("utf-16-le")) // 2 <= 200:
        parser.error("Passwords must match and contain 10–200 characters.")
    salt = os.urandom(16)
    iterations = 100_000
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, iterations, dklen=32)
    encoded_salt, encoded_digest = (base64.b64encode(part).decode("ascii") for part in (salt, digest))
    stored = f"pbkdf2${iterations}${encoded_salt}${encoded_digest}"
    where = f"id = '{args.user_id}' AND is_admin = 1 AND disabled = 0"
    statements = (
        f"UPDATE users SET pw_hash = '{stored}' WHERE {where};\n"
        f"DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE {where});\n"
    )
    try:
        fd = os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        parser.error("The output file already exists. Choose a new path.")
    with os.fdopen(fd, "w", encoding="utf-8") as output:
        output.write(statements)
    print(f"Created {args.output}. Keep this file private and delete it after applying the reset.")


if __name__ == "__main__":
    main()
