import logging
from fastapi import APIRouter, Depends, HTTPException
from google import genai
from google.genai import types
from pydantic import BaseModel, Field

from ..config import get_settings
from ..schemas import Language
from ..security import (
    AuthContext,
    check_rate_limit,
    current_auth,
    current_auth_csrf,
    record_rate_limit_hit,
    sanitize_text,
)
from ..tax_rules import (
    TAX_EFFECTIVE_DATE,
    TAX_RULE_VERSION,
    TAX_SOURCE_CHECKED_DATE,
    VERIFIED_TAX_RULES,
)

router = APIRouter(prefix="/tax", tags=["Tax Guidance"])
logger = logging.getLogger("ojaflow.tax")

_TAX_EXPLAIN_SYSTEM = """
You are OjaFlow's Nigerian Tax Guidance Explainer.
Explain ONLY the verified rule text provided to you in plain, practical language for a Nigerian trader or SME.

STRICT RULES:
1. NEVER invent tax rates, thresholds, exemptions, penalties, or deadlines not present in the provided rule.
2. NEVER calculate or declare a binding final tax liability.
3. Explicitly distinguish verified rule facts from assumptions or missing information.
4. Remind the user that this is educational guidance, not legal or professional tax advice.
5. Keep explanations clear, concise, and free of jargon.
""".strip()


class TaxExplainRequest(BaseModel):
    ruleId: str = Field(min_length=2, max_length=64)
    question: str = Field(min_length=3, max_length=500)
    preferredLanguage: Language = "en"


@router.get("/rules")
def get_verified_tax_rules(_auth: AuthContext = Depends(current_auth)):
    return {
        "ruleVersion": TAX_RULE_VERSION,
        "effectiveDate": TAX_EFFECTIVE_DATE,
        "checkedDate": TAX_SOURCE_CHECKED_DATE,
        "rules": VERIFIED_TAX_RULES,
    }


@router.post("/explain")
def explain_tax_rule(
    payload: TaxExplainRequest,
    auth: AuthContext = Depends(current_auth_csrf),
):
    rate_key = f"ai:tax:{auth.user.id}"
    check_rate_limit(rate_key, max_attempts=20, window_seconds=300)
    record_rate_limit_hit(rate_key, window_seconds=300)

    rule = next((r for r in VERIFIED_TAX_RULES if r["id"] == payload.ruleId), None)
    if not rule:
        raise HTTPException(status_code=404, detail="Verified tax rule not found.")

    settings = get_settings()
    api_key = (settings.gemini_api_key or "").strip()
    if not api_key:
        raise HTTPException(
            status_code=503,
            detail="AI explanation assistant is not configured. Read the verified rule summary and official source link directly.",
        )

    clean_question = sanitize_text(payload.question, 500)
    if len(clean_question) < 3:
        raise HTTPException(status_code=400, detail="Enter a question about this tax rule.")

    language_names = {
        "en": "English",
        "pcm": "Nigerian Pidgin",
        "yo": "Yorùbá",
        "ha": "Hausa",
        "ig": "Igbo",
    }
    lang = language_names.get(payload.preferredLanguage, "English")

    prompt = (
        f"Preferred language: {lang}\n"
        f"Rule Version: {TAX_RULE_VERSION} (Effective {TAX_EFFECTIVE_DATE})\n"
        f"Rule Name: {rule['name']}\n"
        f"Authority: {rule['authority']}\n"
        f"Source: {rule['sourceTitle']} ({rule['sourceUrl']})\n"
        f"Verified Summary: {rule['summary']}\n"
        f"Filing Deadline: {rule['filingDeadline']}\n"
        f"Known Ambiguities: {'; '.join(rule['ambiguities'])}\n\n"
        f"Trader question: {clean_question}"
    )

    try:
        client = genai.Client(api_key=api_key)
        response = client.models.generate_content(
            model=settings.gemini_model,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=_TAX_EXPLAIN_SYSTEM,
                max_output_tokens=500,
                temperature=0.2,
            ),
        )
        answer = (response.text or "").strip()
        if not answer:
            raise ValueError("Empty AI response")
        return {
            "ruleId": rule["id"],
            "ruleVersion": TAX_RULE_VERSION,
            "explanation": answer,
            "sourceUrl": rule["sourceUrl"],
            "disclaimer": "Educational guidance only — not a binding tax assessment or professional advice.",
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("AI tax explain failed (%s)", type(exc).__name__)
        raise HTTPException(
            status_code=502,
            detail="Could not generate an AI explanation right now. Please refer to the verified rule summary and official source link.",
        ) from exc
