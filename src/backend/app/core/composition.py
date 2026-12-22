import unicodedata


def composition_key(text: str | None) -> str:
    """Keep salts, strengths, and every component. Ignore only order, case and whitespace."""
    value = unicodedata.normalize("NFKC", text or "").casefold()
    parts = [" ".join(part.split()) for part in value.split("+")]
    if not all(parts) or any(
        part in {"n/a", "unknown", "unspecified", "-", "na", "none", "not available"} for part in parts
    ):
        return ""
    return "+".join(sorted(parts))
