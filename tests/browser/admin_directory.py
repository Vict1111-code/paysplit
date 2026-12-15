"""Admin directory visual test, synthetic records only."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright, expect
OUT=Path(os.environ.get("PAYSPLIT_VISUAL_EVIDENCE","/tmp/paysplit-visual-evidence"))
OUT.mkdir(parents=True,exist_ok=True)
BASE="http://127.0.0.1:4173"
with sync_playwright() as p:
    browser=p.chromium.launch()
    page=browser.new_page(viewport={"width":1440,"height":1050})
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.route("**/*",lambda route:route.continue_() if route.request.url.startswith(BASE+"/") else route.abort())
    page.goto(BASE+"/tests/browser/admin-directory.html")
    expect(page.get_by_role("heading",name="Fixture Person")).to_be_visible()
    expect(page.get_by_text("•••• 0091",exact=True)).to_be_visible()
    expect(page.locator('td[data-label="Expected salary (₦)"]').first).to_have_text("₦250,000.00")
    expect(page.locator('td[data-label="Expected salary (₦)"]').nth(1)).to_have_text("Not set")
    expect(page.locator(".admin-customer-identity").get_by_text("₦250,000.00",exact=True)).to_be_visible()
    expect(page.get_by_role("button",name="Salary pay-in")).to_have_count(1)
    expect(page.get_by_text("Verification required",exact=True)).to_be_visible()
    for width in [320,390,768,1440]:
        page.set_viewport_size({"width":width,"height":1050})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"),width
        expect(page.get_by_role("button",name="Salary pay-in")).to_be_visible()
    page.screenshot(path=str(OUT/"admin-directory-desktop.png"),full_page=True,animations="disabled")
    page.set_viewport_size({"width":390,"height":844})
    page.screenshot(path=str(OUT/"admin-directory-mobile.png"),full_page=True,animations="disabled")
    page.get_by_role("button",name="Salary pay-in").click()
    expect(page.get_by_text("fixture-a:review",exact=True)).to_be_visible()
    page.get_by_role("button",name="View Pending Person").click()
    expect(page.get_by_text("fixture-b:inspect",exact=True)).to_be_visible()
    assert not errors,errors
    browser.close()
print("Admin directory visual acceptance passed")
