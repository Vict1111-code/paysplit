"""Exercise original PaySplit components with projected simulated data."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
with sync_playwright() as p:
    browser=p.chromium.launch()
    page=browser.new_page(viewport={"width":1440,"height":1000},accept_downloads=True)
    errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
    page.goto("http://127.0.0.1:4173/tests/browser/unified-simulation.html")
    expect(page.locator(".dash-balance-value strong")).to_have_text("₦500,000.00")
    page.get_by_role("button",name="Manage split runs").click()
    page.get_by_role("button",name="Run Now · review").click()
    expect(page.get_by_text("Simulated beneficiary transfer",exact=False)).to_be_visible()
    page.get_by_role("button",name="Confirm Run Now").click()
    expect(page.get_by_text("Simulated split recorded. No real funds moved.")).to_be_visible()
    page.get_by_role("button",name="Dashboard",exact=True).click()
    expect(page.locator(".dash-balance-value strong")).to_have_text("₦175,000.00")
    expect(page.locator(".dash-metric").nth(0).locator("strong")).to_have_text("₦325,000.00")
    expect(page.locator(".dash-metric").nth(1).locator("strong")).to_have_text("₦175,000.00")
    expect(page.get_by_role("table",name="Recent activity").get_by_role("row")).to_have_count(5)
    out=Path("/tmp/paysplit-visual-evidence");out.mkdir(parents=True,exist_ok=True)
    page.screenshot(path=str(out/"unified-simulation-dashboard.png"),full_page=True)
    page.get_by_role("button",name="Transactions",exact=True).click()
    expect(page.get_by_role("table",name="Posted transaction history").get_by_role("row")).to_have_count(5)
    expect(page.get_by_text("Bank payout · My Mother",exact=True)).to_be_visible()
    expect(page.get_by_text("Missing salary credit?",exact=True)).to_have_count(0)
    page.get_by_role("button",name="View details").first.click()
    expect(page.get_by_role("dialog").get_by_text("Simulated",exact=True)).to_be_visible()
    with page.expect_download() as d:
        page.get_by_role("button",name="Download PDF receipt").click()
    assert d.value.path().read_bytes().startswith(b"%PDF")
    assert not errors, errors
    browser.close()
