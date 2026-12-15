"""Real shared dashboard layout, synthetic records only."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright, expect
OUT=Path(os.environ.get("PAYSPLIT_VISUAL_EVIDENCE","/tmp/paysplit-visual-evidence"))
OUT.mkdir(parents=True,exist_ok=True)
BASE="http://127.0.0.1:4173"
with sync_playwright() as p:
    browser=p.chromium.launch()
    page=browser.new_page(viewport={"width":1440,"height":1050})
    errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
    page.goto(BASE+"/tests/browser/dashboard-home.html")
    expect(page.get_by_text("No wallet yet",exact=True)).to_be_visible()
    expect(page.get_by_role("button",name="Complete Onboarding →")).to_be_visible()
    expect(page.get_by_role("heading",name="Salary Allocation & Split Cash Flow")).to_be_visible()
    expect(page.get_by_role("heading",name="Salary Partition")).to_be_visible()
    expect(page.get_by_role("heading",name="Recent Activity & Splits")).to_be_visible()
    page.screenshot(path=str(OUT/"dashboard-unverified-desktop.png"),full_page=True,animations="disabled")
    page.get_by_role("button",name="Complete Onboarding →").click()
    expect(page.get_by_text("Action: onboard")).to_be_visible()
    page.get_by_role("button",name="Toggle verified fixture").click()
    expect(page.get_by_text("No wallet yet",exact=True)).to_have_count(0)
    expect(page.get_by_role("button",name="Complete Onboarding →")).to_have_count(0)
    expect(page.locator(".dash-balance-value strong")).to_have_text("₦750.00")
    page.screenshot(path=str(OUT/"dashboard-verified-desktop.png"),full_page=True,animations="disabled")
    page.get_by_role("button",name="Hide salary balance").click()
    expect(page.get_by_text("••••••",exact=True)).to_be_visible()
    page.get_by_role("button",name="Show salary balance").click()
    page.get_by_role("button",name="View Account Details").click()
    expect(page.get_by_text("Action: account")).to_be_visible()
    page.get_by_role("button",name="＋ Create Wallet").click()
    expect(page.get_by_text("Action: create")).to_be_visible()
    page.get_by_label("Search recent activity").fill("absent")
    expect(page.get_by_text("No matching activity")).to_be_visible()
    page.set_viewport_size({"width":390,"height":844})
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    page.get_by_label("Search recent activity").fill("")
    expect(page.get_by_text("1 active rule",exact=True)).to_be_visible()
    expect(page.get_by_text("1 wallet",exact=True)).to_be_visible()
    expect(page.locator(".dash-fund")).to_have_attribute("data-recorded","true")
    for width in [320,390,768,1440]:
        page.set_viewport_size({"width":width,"height":844})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), width
        for selector in [".dash-activity-state",".dash-activity-amount"]:
            field=page.locator(selector).first
            expect(field).to_be_visible()
            bounds=field.bounding_box()
            assert bounds and bounds["x"] >= 0 and bounds["x"]+bounds["width"] <= width+1, (width,selector,bounds)
    page.set_viewport_size({"width":390,"height":844})
    page.screenshot(path=str(OUT/"dashboard-verified-mobile.png"),full_page=True,animations="disabled")
    assert not errors,errors
    browser.close()
print("Shared dashboard fixture passed")
