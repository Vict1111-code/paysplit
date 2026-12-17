"""Real salary wizard UI with in-memory persisted-plan port and fixture editors."""
from playwright.sync_api import sync_playwright, expect
from contrast import assert_contrast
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
    page.goto(BASE+"/tests/browser/salary-setup.html")
    expect(page.get_by_role("heading",name="Configure your Salary Partitions")).to_be_visible()
    assert_contrast(page.locator(".setup-note"))
    assert_contrast(page.get_by_role("button",name="Save and next"))
    page.screenshot(path=str(OUT/"salary-setup-income-mobile.png"),full_page=True,animations="disabled")
    page.get_by_label("Expected salary amount").fill("850000")
    page.get_by_label("Expected payday of month").select_option("31")
    page.get_by_role("button",name="Save and next").click()
    expect(page.get_by_text("Isolated wallet editor fixture")).to_be_visible()
    page.get_by_role("button",name="Save fixture wallet").click()
    page.get_by_role("button",name="Go back").click()
    expect(page.get_by_label("Expected salary amount")).to_have_value("850000")
    page.get_by_role("button",name="Save and next").click()
    page.get_by_role("button",name="Next",exact=True).click()
    expect(page.get_by_text("Isolated beneficiary editor fixture")).to_be_visible()
    page.get_by_role("button",name="Next",exact=True).click()
    page.get_by_role("button",name="Review saved plan").click()
    complete=page.get_by_role("button",name="Complete setup & launch dashboard")
    expect(complete).to_be_disabled()
    page.get_by_role("button",name="Go back").click()
    page.get_by_role("button",name="Activate fixture rule").click()
    page.get_by_role("button",name="Review saved plan").click()
    expect(page.get_by_text("₦212,500.00",exact=True)).to_be_visible()
    page.evaluate("window.changeFixtureRule()")
    complete.click()
    expect(page.get_by_role("alert")).to_contain_text("Saved plan changed")
    expect(page.get_by_text("₦255,000.00",exact=True)).to_be_visible()
    assert page.evaluate("document.querySelector('.salary-setup').scrollWidth <= document.querySelector('.salary-setup').clientWidth + 1")
    complete.click()
    expect(page.get_by_text("Setup completed",exact=True)).to_be_visible()
    expect(page.get_by_role("heading",name="All Salary Rules")).to_be_visible()
    expect(page.get_by_text("₦255,000.00",exact=True).first).to_be_visible()
    page.get_by_label("Search salary rules").fill("missing")
    expect(page.get_by_text("No matching rules.")).to_be_visible()
    page.get_by_label("Search salary rules").fill("")
    for width in [320,390,768,1440]:
        page.set_viewport_size({"width":width,"height":844})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"),width
        expect(page.get_by_role("button",name="Pause",exact=True)).to_be_visible()
    page.screenshot(path=str(OUT/"split-rules-desktop.png"),full_page=True,animations="disabled")
    page.set_viewport_size({"width":390,"height":844})
    page.screenshot(path=str(OUT/"split-rules-mobile.png"),full_page=True,animations="disabled")
    page.get_by_role("button",name="Open salary setup").click()
    expect(page.get_by_label("Expected salary amount")).to_have_value("850000")
    expect(page.get_by_label("Expected payday of month")).to_have_value("31")
    assert not errors,errors
    assert not external,external
    context.close();browser.close()
print("Salary setup browser acceptance passed (fixture editors and persisted-plan port)")
