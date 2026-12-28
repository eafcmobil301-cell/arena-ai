from fastapi.testclient import TestClient

from arta_studio.app import app, fast_local_answer


def test_short_smalltalk_and_math_have_deterministic_fast_answers():
    assert fast_local_answer("سلام") == "سلام! من سیمرغم. چطور می‌تونم کمکت کنم؟"
    assert fast_local_answer("سلام، چطوری؟").startswith("خوبم")
    assert fast_local_answer("از خودت بگو").startswith("من سیمرغم")
    assert fast_local_answer("چه کارهایی می‌تونی؟").startswith("گزینه‌های سیمرغ")
    assert fast_local_answer("۱۲۵ ضربدر ۸") == "۱۲۵ * ۸ = ۱۰۰۰"
    assert fast_local_answer("حاصل ۱۲۵×۸ چقدر میشه؟") == "۱۲۵*۸ = ۱۰۰۰"
    assert fast_local_answer("۱۰ منها ۳") == "۱۰ - ۳ = ۷"
    assert fast_local_answer("2+2=") == "۲+۲ = ۴"


def test_fast_answer_is_returned_without_a_job():
    with TestClient(app) as client:
        response = client.post("/api/agent/command", json={"message": "سلام"})
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["fast_path"] is True
    assert "job" not in payload
    assert payload["activities"][0]["type"] == "local"
    assert payload["activities"][0]["status"] == "completed"


def test_non_trivial_request_does_not_use_fast_lane():
    assert fast_local_answer("یک فیلم سینمایی درباره دریا بساز") is None
