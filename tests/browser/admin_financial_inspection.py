"""Financial inspection, synthetic browser records only."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright, expect
BASE="http://127.0.0.1:4173"
OUT=Path(os.environ.get("PAYSPLIT_VISUAL_EVIDENCE","/tmp/paysplit-visual-evidence"))
OUT.mkdir(parents=True,exist_ok=True)
with sync_playwright() as p:
    browser=p.chromium.launch()
    page=browser.new_page(viewport={"width":1440,"height":1050})
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.route("**/*",lambda route:route.continue_() if route.request.url.startswith(BASE+"/") else route.abort())
    page.goto(BASE+"/tests/browser/final-acceptance.html")
    posted=page.get_by_role("table",name="Recent posted movements")
    expect(posted.get_by_text("+₦1,000.00",exact=True)).to_be_visible()
    page.get_by_label("Search recent posted movements").fill("no matching reference")
    expect(page.get_by_text("No matching records.",exact=True)).to_be_visible()
    page.get_by_label("Search recent posted movements").fill("")
    splits=page.get_by_role("table",name="Recent salary split runs")
    splits.locator("summary").click()
    expect(splits.get_by_text("Available before rule: ₦1,000.00",exact=True)).to_be_visible()
    for width in [320,390,768,1440]:
        page.set_viewport_size({"width":width,"height":900})
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1"),width
        expect(posted.get_by_text("+₦1,000.00",exact=True)).to_be_visible()
    page.locator(".admin-wallet-records").last.screenshot(path=str(OUT/"admin-financial-inspection-desktop.png"),animations="disabled")
    page.set_viewport_size({"width":390,"height":844})
    page.locator(".admin-wallet-records").last.screenshot(path=str(OUT/"admin-financial-inspection-mobile.png"),animations="disabled")
    page.get_by_role("button",name="Wallets",exact=True).click()
    expect(page.get_by_label("Savings progress for Emergency savings")).to_have_attribute("value","2500")
    expect(page.get_by_role("table",name="Wallet activity")).to_be_visible()
    page.get_by_role("button",name="Beneficiaries",exact=True).click()
    expect(page.get_by_role("heading",name="Family support · Fixture bank · ••••0091")).to_be_visible()
    expect(page.get_by_role("table",name="Beneficiary payout operations")).to_be_visible()
    assert not errors,errors
    browser.close()
print("Admin financial inspection browser acceptance passed")
