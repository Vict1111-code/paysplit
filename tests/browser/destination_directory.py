"""Real directory component, synthetic records only; no database writes."""
from playwright.sync_api import sync_playwright, expect
from pathlib import Path
import os
OUT=Path(os.environ.get('PAYSPLIT_VISUAL_EVIDENCE','/tmp/paysplit-visual-evidence'))
OUT.mkdir(parents=True,exist_ok=True)
BASE="http://127.0.0.1:4173"
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True)
    context=browser.new_context(viewport={"width":390,"height":844},service_workers="block")
    page=context.new_page()
    errors,external=[],[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    def guard(route):
        if not route.request.url.startswith(BASE+"/"):
            external.append(route.request.url);route.abort()
        else:route.continue_()
    context.route("**/*",guard)
    page.goto(BASE+"/tests/browser/destination-directory.html")
    expect(page.get_by_text("₦950.00",exact=True)).to_be_visible()
    expect(page.get_by_text("Target achieved",exact=True)).to_be_visible()
    expect(page.get_by_label("Savings progress for Emergency fund")).to_have_attribute("value","2500")
    for width in [320,390,768,1440]:
        page.set_viewport_size({"width":width,"height":900})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), width
        expect(page.get_by_role("heading",name="Emergency fund")).to_be_visible()
    page.screenshot(path=str(OUT/"destinations-wallets-desktop.png"),full_page=True,animations="disabled")
    page.set_viewport_size({"width":390,"height":844})
    page.screenshot(path=str(OUT/"destinations-wallets-mobile.png"),full_page=True,animations="disabled")
    page.get_by_label("Category",exact=True).select_option("Emergency")
    expect(page.get_by_role("heading",name="Rent fund")).to_have_count(0)
    page.get_by_role("button",name="Details",exact=True).click()
    expect(page.get_by_text("Action: activity:a")).to_be_visible()
    expect(page.get_by_role("heading",name="Wallet Transaction History")).to_be_visible()
    expect(page.get_by_text("Unavailable",exact=True)).to_be_visible()
    expect(page.get_by_role("table",name="Wallet Transaction History").get_by_text("+₦250.00",exact=True)).to_be_visible()
    expect(page.get_by_role("table",name="Wallet Transaction History").get_by_text("Rent fund",exact=True)).to_have_count(0)
    page.screenshot(path=str(OUT/"wallet-detail-mobile.png"),full_page=True,animations="disabled")
    page.set_viewport_size({"width":1440,"height":900})
    page.screenshot(path=str(OUT/"wallet-detail-desktop.png"),full_page=True,animations="disabled")
    page.get_by_role("button",name="All destinations").click()
    page.set_viewport_size({"width":390,"height":844})
    expect(page.get_by_role("heading",name="All Wallet Activity")).to_be_visible()
    page.get_by_role("button",name="Money out").click()
    expect(page.get_by_text("No matching activity.")).to_be_visible()
    page.get_by_role("button",name="Money in").click()
    expect(page.get_by_role("table",name="All Wallet Activity").get_by_text("+₦700.00",exact=True)).to_be_visible()
    page.get_by_label("Search destinations").fill("not present")
    expect(page.get_by_text("No destinations match your filters.")).to_be_visible()
    page.get_by_role("button",name="Clear filters").click()
    page.get_by_role("button",name="Beneficiaries").click()
    expect(page.get_by_text("Page 1 of 2")).to_be_visible()
    page.get_by_role("button",name="Next",exact=True).click()
    expect(page.get_by_text("Page 2 of 2")).to_be_visible()
    page.get_by_label("Linked rule").select_option("paused")
    expect(page.get_by_text("Family support",exact=True)).to_be_visible()
    expect(page.get_by_text("Page 1 of 1")).to_be_visible()
    expect(page.get_by_text("••••••0091",exact=True)).to_be_visible()
    expect(page.get_by_text("0000000091",exact=True)).to_have_count(0)
    for width in [320,390,768,1440]:
        page.set_viewport_size({"width":width,"height":900})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), width
        field=page.get_by_text("••••••0091",exact=True)
        bounds=field.bounding_box()
        assert bounds and bounds["x"]>=0 and bounds["x"]+bounds["width"]<=width+1
    page.screenshot(path=str(OUT/"destinations-beneficiaries-desktop.png"),full_page=True,animations="disabled")
    page.set_viewport_size({"width":390,"height":844})
    page.screenshot(path=str(OUT/"destinations-beneficiaries-mobile.png"),full_page=True,animations="disabled")
    page.get_by_role("button",name="Details",exact=True).click()
    expect(page.get_by_role("heading",name="Transfer History")).to_be_visible()
    expect(page.get_by_text("••••••0091",exact=True)).to_be_visible()
    expect(page.get_by_text("0000000091",exact=True)).to_have_count(0)
    expect(page.get_by_role("table",name="Transfer History").get_by_text("pending",exact=True)).to_be_visible()
    expect(page.get_by_role("table",name="Transfer History").get_by_text("₦200.00",exact=True)).to_be_visible()
    for width in [320,390,768,1440]:
        page.set_viewport_size({"width":width,"height":900})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"),width
    page.screenshot(path=str(OUT/"beneficiary-detail-desktop.png"),full_page=True,animations="disabled")
    page.set_viewport_size({"width":390,"height":844})
    page.screenshot(path=str(OUT/"beneficiary-detail-mobile.png"),full_page=True,animations="disabled")
    page.get_by_role("button",name="Reconfigure rule").click()
    expect(page.get_by_text("Action: rule:c")).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert not errors,errors
    assert not external,external
    context.close();browser.close()
print("Destination directory browser acceptance passed (synthetic records)")
