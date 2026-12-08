import json
import logging
import re
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from google import genai
from google.genai import types
from pydantic import BaseModel, Field, ValidationError

from ..ai_provider import classify_gemini_error
from ..config import get_settings
from ..schemas import Language
from ..security import (
    AuthContext,
    check_rate_limit,
    current_auth_csrf,
    record_rate_limit_hit,
    sanitize_text,
)
from .media import MAX_IMAGE_BYTES, MIME_BY_EXT, _detect_image_extension

router = APIRouter(prefix="/ai", tags=["AI Records"])
logger = logging.getLogger("ojaflow.ai_records")

AiCategory = Literal["sale", "expense", "inventory", "debt_payment"]
PaymentMethod = Literal["Cash", "Transfer", "POS", "Credit"]
ExpenseCategory = Literal["Transport", "Supplies", "Rent", "Utilities", "Salary", "Other"]
InventoryAction = Literal["add_product", "restock", "adjust_stock"]
ConfidenceLevel = Literal["high", "medium", "low"]

ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

_PARSE_SYSTEM_INSTRUCTION = """
You are OjaFlow's structured business record extractor for Nigerian traders and SMEs.
Your ONLY job is to extract structured transaction fields from the user's description into valid JSON.

STRICT RULES:
1. NEVER invent or guess financial amounts, dates, customer names, or payment methods that are not stated.
2. If the user does not state a date (e.g. "today" or an explicit date), leave transactionDate as null and add "transactionDate" to missingFields.
3. If the user says "sold" without stating how money was received (cash, transfer, POS, or credit), leave paymentMethod as null and add "paymentMethod" to missingFields.
4. Do NOT mark a credit or partial-payment transaction as fully paid in Cash.
5. For inventory, match matchedProductName ONLY when there is clear evidence it matches one of the provided existing product names.
6. Put fields explicitly stated by the user in explicitFields, inferred fields in inferredFields, and required missing fields in missingFields.
7. Return ONLY JSON matching the schema.
""".strip()

_VISION_SYSTEM_INSTRUCTION = """
You are OjaFlow's product packaging reader for Nigerian retail traders.
Inspect the product image and extract ONLY what is clearly visible on the product or packaging.

STRICT RULES:
1. NEVER guess or infer sellingPrice or costPrice from a photograph.
2. NEVER claim a product is authentic, genuine, safe, or NAFDAC-approved.
3. If packaging text, brand, or package size is blurry, partially visible, or ambiguous, leave that field null or add it to uncertainFields.
4. Set possibleMatchName ONLY if the visible product clearly matches one of the provided existing inventory product names.
5. Return ONLY JSON matching the schema.
""".strip()


class AiParseRecordRequest(BaseModel):
    category: AiCategory
    text: str = Field(min_length=2, max_length=1000)
    preferredLanguage: Language = "en"
    productNames: list[str] = Field(default_factory=list, max_length=80)
    customerNames: list[str] = Field(default_factory=list, max_length=60)
    debtNames: list[str] = Field(default_factory=list, max_length=60)


class AiParsedRecordDraft(BaseModel):
    category: AiCategory
    itemName: str | None = None
    quantity: float | None = None
    unitPrice: float | None = None
    computedTotal: float | None = None
    paymentMethod: PaymentMethod | None = None
    customerName: str | None = None
    expenseCategory: ExpenseCategory | None = None
    description: str | None = None
    amount: float | None = None
    transactionDate: str | None = None
    inventoryAction: InventoryAction | None = None
    productCategory: str | None = None
    costPrice: float | None = None
    sellingPrice: float | None = None
    stockDelta: float | None = None
    matchedProductName: str | None = None
    matchedDebtName: str | None = None
    debtType: Literal["customer", "supplier"] | None = None
    explicitFields: list[str] = Field(default_factory=list)
    inferredFields: list[str] = Field(default_factory=list)
    missingFields: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class AiProductRecognitionDraft(BaseModel):
    productName: str | None = None
    brandOrText: str | None = None
    category: str | None = None
    packageSize: str | None = None
    possibleMatchName: str | None = None
    confidence: ConfidenceLevel = "low"
    uncertainFields: list[str] = Field(default_factory=list)
    notes: list[str] = Field(default_factory=list)
    requiresReview: bool = True


def _get_genai_client() -> tuple[genai.Client, str]:
    settings = get_settings()
    api_key = (settings.gemini_api_key or "").strip()
    if not api_key:
        raise HTTPException(
            status_code=503,
            detail="AI record assistant is not configured on the server yet. You can still enter details manually.",
        )
    return genai.Client(api_key=api_key), settings.gemini_model


def _valid_iso_date(raw: str | None) -> str | None:
    if not raw:
        return None
    cleaned = sanitize_text(raw, 20)
    if not ISO_DATE_RE.fullmatch(cleaned):
        return None
    try:
        date.fromisoformat(cleaned)
        return cleaned
    except ValueError:
        return None


def _clean_positive(val: float | None, *, allow_zero: bool = False) -> float | None:
    if val is None:
        return None
    try:
        num = float(val)
    except (TypeError, ValueError):
        return None
    if num < 0 or (not allow_zero and num <= 0):
        return None
    return round(num, 2)


def _dedupe_list(items: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for item in items:
        cleaned = sanitize_text(str(item), 120)
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            out.append(cleaned)
    return out


def _normalize_parsed_draft(
    raw_draft: AiParsedRecordDraft,
    requested_category: AiCategory,
    today_str: str,
) -> AiParsedRecordDraft:
    missing = list(raw_draft.missingFields)
    warnings = list(raw_draft.warnings)

    item_name = sanitize_text(raw_draft.itemName or "", 140) or None
    description = sanitize_text(raw_draft.description or "", 240) or None
    customer_name = sanitize_text(raw_draft.customerName or "", 120) or None
    product_category = sanitize_text(raw_draft.productCategory or "", 80) or None
    matched_product = sanitize_text(raw_draft.matchedProductName or "", 140) or None
    matched_debt = sanitize_text(raw_draft.matchedDebtName or "", 120) or None

    tx_date = _valid_iso_date(raw_draft.transactionDate)
    if raw_draft.transactionDate and not tx_date:
        warnings.append("Proposed date was invalid and cleared for manual review.")

    quantity = _clean_positive(raw_draft.quantity, allow_zero=False)
    unit_price = _clean_positive(raw_draft.unitPrice, allow_zero=True)
    amount = _clean_positive(raw_draft.amount, allow_zero=False)
    cost_price = _clean_positive(raw_draft.costPrice, allow_zero=True)
    selling_price = _clean_positive(raw_draft.sellingPrice, allow_zero=True)

    stock_delta: float | None = None
    if raw_draft.stockDelta is not None:
        try:
            delta_val = float(raw_draft.stockDelta)
            if delta_val != 0:
                stock_delta = round(delta_val, 2)
        except (TypeError, ValueError):
            stock_delta = None

    # Trusted server-side financial total calculation
    computed_total: float | None = None
    if quantity is not None and unit_price is not None:
        computed_total = round(quantity * unit_price, 2)

    if requested_category == "sale":
        if not item_name:
            missing.append("itemName")
        if quantity is None:
            missing.append("quantity")
        if unit_price is None:
            missing.append("unitPrice")
        if raw_draft.paymentMethod is None:
            missing.append("paymentMethod")
        if not tx_date:
            tx_date = today_str if "today" in " ".join(raw_draft.explicitFields).lower() else None
    elif requested_category == "expense":
        if not description:
            missing.append("description")
        if amount is None:
            missing.append("amount")
        if raw_draft.expenseCategory is None:
            missing.append("expenseCategory")
        if not tx_date:
            missing.append("transactionDate")
    elif requested_category == "inventory":
        if not item_name:
            missing.append("itemName")
        if stock_delta is None:
            missing.append("stockDelta")
        if raw_draft.inventoryAction in (None, "add_product") and not matched_product:
            if not product_category:
                missing.append("productCategory")
            if cost_price is None:
                missing.append("costPrice")
            if selling_price is None:
                missing.append("sellingPrice")
    elif requested_category == "debt_payment":
        if not (matched_debt or customer_name):
            missing.append("matchedDebtName")
        if amount is None:
            missing.append("amount")

    return AiParsedRecordDraft(
        category=requested_category,
        itemName=item_name,
        quantity=quantity,
        unitPrice=unit_price,
        computedTotal=computed_total,
        paymentMethod=raw_draft.paymentMethod,
        customerName=customer_name,
        expenseCategory=raw_draft.expenseCategory,
        description=description,
        amount=amount,
        transactionDate=tx_date,
        inventoryAction=raw_draft.inventoryAction,
        productCategory=product_category,
        costPrice=cost_price,
        sellingPrice=selling_price,
        stockDelta=stock_delta,
        matchedProductName=matched_product,
        matchedDebtName=matched_debt,
        debtType=raw_draft.debtType,
        explicitFields=_dedupe_list(raw_draft.explicitFields),
        inferredFields=_dedupe_list(raw_draft.inferredFields),
        missingFields=_dedupe_list(missing),
        warnings=_dedupe_list(warnings),
    )


def _extract_json_object(raw_text: str) -> dict:
    cleaned = (raw_text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    parsed = json.loads(cleaned)
    if not isinstance(parsed, dict):
        raise ValueError("AI provider did not return a JSON object.")
    return parsed


@router.post("/parse-record", response_model=AiParsedRecordDraft)
def parse_business_record(
    payload: AiParseRecordRequest,
    auth: AuthContext = Depends(current_auth_csrf),
):
    rate_key = f"ai:parse:{auth.user.id}"
    check_rate_limit(rate_key, max_attempts=30, window_seconds=300)
    record_rate_limit_hit(rate_key, window_seconds=300)

    client, model = _get_genai_client()
    clean_text = sanitize_text(payload.text, 1000)
    if len(clean_text) < 2:
        raise HTTPException(status_code=400, detail="Describe the transaction before submitting.")

    today_str = date.today().isoformat()
    context_summary = {
        "today": today_str,
        "requestedCategory": payload.category,
        "existingProductNames": [sanitize_text(n, 80) for n in payload.productNames[:60] if n.strip()],
        "existingCustomerNames": [sanitize_text(n, 80) for n in payload.customerNames[:40] if n.strip()],
        "existingDebtNames": [sanitize_text(n, 80) for n in payload.debtNames[:40] if n.strip()],
    }

    prompt = (
        f"Context:\n{json.dumps(context_summary, ensure_ascii=False)}\n\n"
        f"Trader description:\n{clean_text}"
    )

    try:
        response = client.models.generate_content(
            model=model,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=_PARSE_SYSTEM_INSTRUCTION,
                response_mime_type="application/json",
                response_schema=AiParsedRecordDraft,
                max_output_tokens=700,
                temperature=0.1,
            ),
        )
        raw_obj = _extract_json_object(response.text or "")
        raw_obj["category"] = payload.category
        parsed = AiParsedRecordDraft.model_validate(raw_obj)
    except HTTPException:
        raise
    except (json.JSONDecodeError, ValidationError, ValueError) as exc:
        logger.warning("AI parse-record returned malformed output (%s)", type(exc).__name__)
        raise HTTPException(
            status_code=502,
            detail="AI could not structure that description cleanly. Please edit your note or enter the fields manually.",
        ) from exc
    except Exception as exc:
        http_status, category, safe_detail = classify_gemini_error(
            exc,
            timeout_status=502,
            default_detail="AI assistant is temporarily unavailable. You can continue entering your record manually.",
        )
        logger.warning(
            "AI parse-record provider failure: category=%s error_type=%s model=%s status=%s",
            category,
            type(exc).__name__,
            model,
            http_status,
        )
        raise HTTPException(
            status_code=http_status,
            detail=safe_detail,
        ) from exc

    return _normalize_parsed_draft(parsed, payload.category, today_str)


@router.post("/recognize-product", response_model=AiProductRecognitionDraft)
async def recognize_product_photo(
    file: UploadFile = File(...),
    existingProducts: str = Form("[]"),
    auth: AuthContext = Depends(current_auth_csrf),
):
    rate_key = f"ai:vision:{auth.user.id}"
    check_rate_limit(rate_key, max_attempts=20, window_seconds=300)
    record_rate_limit_hit(rate_key, window_seconds=300)

    raw = await file.read(MAX_IMAGE_BYTES + 1)
    if not raw:
        raise HTTPException(status_code=400, detail="Uploaded image file is empty.")
    if len(raw) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Image exceeds the 2 MB maximum size.")

    ext = _detect_image_extension(raw)
    if not ext:
        raise HTTPException(
            status_code=415,
            detail="Unsupported image format. Only JPEG, PNG, and WebP images are allowed.",
        )

    try:
        parsed_names = json.loads(existingProducts or "[]")
        product_names = (
            [sanitize_text(str(item), 80) for item in parsed_names[:80] if str(item).strip()]
            if isinstance(parsed_names, list)
            else []
        )
    except json.JSONDecodeError:
        product_names = []

    client, model = _get_genai_client()
    prompt = (
        "Inspect this product photo and return visible packaging details.\n"
        f"Existing inventory product names (for possible match only): {json.dumps(product_names, ensure_ascii=False)}"
    )

    try:
        response = client.models.generate_content(
            model=model,
            contents=[
                types.Part.from_bytes(data=raw, mime_type=MIME_BY_EXT[ext]),
                prompt,
            ],
            config=types.GenerateContentConfig(
                system_instruction=_VISION_SYSTEM_INSTRUCTION,
                response_mime_type="application/json",
                response_schema=AiProductRecognitionDraft,
                max_output_tokens=500,
                temperature=0.1,
            ),
        )
        raw_obj = _extract_json_object(response.text or "")
        parsed = AiProductRecognitionDraft.model_validate(raw_obj)
    except HTTPException:
        raise
    except (json.JSONDecodeError, ValidationError, ValueError) as exc:
        logger.warning("AI recognize-product returned malformed output (%s)", type(exc).__name__)
        raise HTTPException(
            status_code=502,
            detail="Could not read product details from this photo. Please fill in the form manually.",
        ) from exc
    except Exception as exc:
        http_status, category, safe_detail = classify_gemini_error(
            exc,
            timeout_status=502,
            default_detail="Photo recognition is temporarily unavailable. You can still enter the product manually.",
        )
        logger.warning(
            "AI recognize-product provider failure: category=%s error_type=%s model=%s status=%s",
            category,
            type(exc).__name__,
            model,
            http_status,
        )
        raise HTTPException(
            status_code=http_status,
            detail=safe_detail,
        ) from exc

    notes = _dedupe_list([
        *parsed.notes,
        "Selling price and cost price cannot be inferred from a photo — please enter them manually.",
    ])
    return AiProductRecognitionDraft(
        productName=sanitize_text(parsed.productName or "", 140) or None,
        brandOrText=sanitize_text(parsed.brandOrText or "", 140) or None,
        category=sanitize_text(parsed.category or "", 80) or None,
        packageSize=sanitize_text(parsed.packageSize or "", 60) or None,
        possibleMatchName=sanitize_text(parsed.possibleMatchName or "", 140) or None,
        confidence=parsed.confidence,
        uncertainFields=_dedupe_list(parsed.uncertainFields),
        notes=notes,
        requiresReview=True,
    )
