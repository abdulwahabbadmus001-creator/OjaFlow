"""Shared Gemini provider error classification (secret-free)."""

from google.genai import errors as genai_errors


def classify_gemini_error(
    exc: Exception,
    *,
    default_detail: str,
    timeout_status: int = 504,
) -> tuple[int, str, str]:
    """
    Classify a Gemini SDK / transport exception into:
    (http_status_code, technical_category, safe_user_detail).
    Never returns raw exception messages that could leak internal details.
    """
    status_code = getattr(exc, "code", None)
    if not isinstance(status_code, int):
        status_code = getattr(exc, "status_code", None)
    text = str(exc).lower()

    if isinstance(exc, TimeoutError) or "timed out" in text or "timeout" in text:
        return (
            timeout_status,
            "timeout",
            "The AI assistant timed out while responding. Please try again.",
        )

    if (
        status_code == 429
        or "resource_exhausted" in text
        or "quota" in text
        or "rate limit" in text
        or "too many requests" in text
    ):
        return (
            429,
            "rate_limited_or_quota",
            "The AI service has reached its rate limit or quota. Please wait a moment and try again.",
        )

    if (
        status_code in (401, 403)
        or "api_key_invalid" in text
        or "api key not valid" in text
        or "invalid api key" in text
        or "permission_denied" in text
    ):
        return (
            502,
            "invalid_credentials",
            "The server's AI credentials were rejected by the provider. Please contact the administrator.",
        )

    if (
        status_code == 404
        or "not_found" in text
        or ("model" in text and ("not found" in text or "not supported" in text))
    ):
        return (
            502,
            "model_unavailable",
            "The configured AI model is unavailable on the provider. Please contact the administrator.",
        )

    if (
        isinstance(exc, genai_errors.ServerError)
        or (isinstance(status_code, int) and 500 <= status_code < 600)
    ):
        return (
            502,
            "provider_5xx",
            "The AI provider is experiencing temporary server issues. Please try again shortly.",
        )

    if isinstance(exc, ValueError):
        return (
            502,
            "malformed_response",
            default_detail,
        )

    return (
        502,
        "provider_error",
        default_detail,
    )
