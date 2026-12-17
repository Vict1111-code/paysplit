"""Actual admin reporting and inbox components, synthetic data only."""
from pathlib import Path
import os
import csv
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
    expect(page.get_by_role("heading",name="Wallet financial overview")).to_be_visible()
    expect(page.get_by_text("Confirmed net salary",exact=False)).to_be_visible()
    expect(page.get_by_text("Provider confirmed but unposted: 0",exact=False)).to_be_visible()
    page.locator("summary").filter(has_text="₦1,000.00 · Posted").first.click()
    page.get_by_role("button",name="Inspect customer").click()
    expect(page.get_by_text("Inspected owner: af000000-0000-4000-8000-000000000001")).to_be_visible()
    page.get_by_role("button",name="Wallets",exact=True).click()
    expect(page.get_by_role("heading",name="Emergency savings · Emergency")).to_be_visible()
    page.get_by_role("button",name="Beneficiaries",exact=True).click()
    expect(page.get_by_role("heading",name="Family support · Fixture bank · ••••0091")).to_be_visible()
    page.get_by_role("button",name="Transactions",exact=True).click()
    expect(page.get_by_role("heading",name="Recent salary split runs")).to_be_visible()
    page.screenshot(path=str(OUT/"admin-report-desktop.png"),full_page=True,animations="disabled")
    for state in ["disabled","error","invalid","available"]:
        page.get_by_label("Report fixture").select_option(state)
        if state=="disabled":
            expect(page.get_by_text("Wallet accounting release is not enabled.")).to_be_visible()
        elif state in ["error","invalid"]:
            expect(page.get_by_role("alert")).to_have_text("Wallet reporting unavailable. Refresh before making decisions.")
        else:
            expect(page.get_by_text("Confirmed net salary",exact=False)).to_be_visible()
    for state in ["empty","error","invalid","available"]:
        page.get_by_label("Inbox fixture").select_option(state)
        page.get_by_role("button",name="Open notification inbox").click()
        dlg=page.get_by_role("dialog",name="Notifications")
        expect(dlg).to_be_visible()
        if state=="empty":
            expect(dlg.get_by_text("No matching notices.")).to_be_visible()
        elif state in ["error","invalid"]:
            expect(dlg.get_by_role("alert")).to_have_text("Notices unavailable. Refresh to retry.")
        else:
            expect(dlg.get_by_text("Email: Accepted by email service")).to_be_visible()
            expect(dlg.get_by_text("Email: Email preference disabled")).to_be_visible()
            dlg.get_by_label("Notice category").select_option("Transfer")
            expect(dlg.get_by_text("Transfer failed",exact=True)).to_be_visible()
            expect(dlg.get_by_text("Confirmed salary credit",exact=True)).to_have_count(0)
            dlg.get_by_label("Notice category").select_option("all")
            dlg.get_by_role("button",name="Refresh notices").click()
            expect(dlg.get_by_text("Salary split processed",exact=True)).to_be_visible()
            page.screenshot(path=str(OUT/"notification-inbox-desktop.png"),animations="disabled")
        page.keyboard.press("Escape")
        expect(dlg).to_have_count(0)
        expect(page.get_by_role("button",name="Open notification inbox")).to_be_focused()
    page.set_viewport_size({"width":390,"height":844})
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    page.screenshot(path=str(OUT/"admin-report-mobile.png"),full_page=True,animations="disabled")
    page.get_by_role("button",name="Open notification inbox").click()
    expect(page.get_by_role("dialog",name="Notifications").get_by_text("Salary split processed",exact=True)).to_be_visible()
    page.screenshot(path=str(OUT/"notification-inbox-mobile.png"),animations="disabled")
    page.keyboard.press("Escape")
    page.get_by_role("button",name="Open analytics fixture").click()
    analytics=page.get_by_role("region",name="Analytics fixture")
    export=analytics.get_by_role("button",name="Export six-month CSV")
    expect(export).to_be_visible()
    for width in [320,390,768,1440]:
        page.set_viewport_size({"width":width,"height":900})
        expect(analytics.get_by_role("heading",name="Analytics",exact=True)).to_be_visible()
        assert analytics.locator(".wallet-analytics").evaluate("(el)=>el.scrollWidth <= el.clientWidth + 1"),width
        expect(analytics.get_by_role("img",name="Net salary partition")).to_be_visible()
        assert analytics.locator(".analytics-month-label").evaluate_all("""els=>els.every((el,i)=>{const a=el.getBoundingClientRect();const next=els[i+1]?.getBoundingClientRect();return !next||a.right<=next.left+1})"""),width
        assert analytics.locator(".analytics-month-label").evaluate_all("els=>els.every(el=>el.scrollWidth<=el.clientWidth+1)"),width
    analytics.locator(".wallet-analytics").screenshot(path=str(OUT/"analytics-desktop.png"),animations="disabled")
    page.set_viewport_size({"width":390,"height":844})
    analytics.locator(".wallet-analytics").screenshot(path=str(OUT/"analytics-mobile.png"),animations="disabled")
    analytics.get_by_label("Salary month").select_option("2026-07-01")
    expect(analytics.get_by_text("No confirmed salary",exact=True)).to_be_visible()
    analytics.get_by_role("button",name="Dec 26: savings ₦250.00, transfers ₦0.00").click()
    expect(analytics.get_by_label("Salary month")).to_have_value("2026-12-01")
    analytics.get_by_label("Salary month").select_option("2026-07-01")
    with page.expect_download() as event:
        export.click()
    download=event.value
    assert download.suggested_filename=="PaySplit-analytics-2026-07-2026-12.csv"
    with open(download.path(),encoding="utf-8",newline="") as handle:
        rows=list(csv.DictReader(handle))
    assert len(rows)==6
    assert rows[0]["salary_month_wat"]=="2026-07" and rows[0]["settled_rule_percent"]==""
    assert rows[-1]["salary_month_wat"]=="2026-12"
    assert rows[-1]["net_ngn"]=="1000.00" and rows[-1]["savings_ngn"]=="250.00"
    assert rows[-1]["unallocated_before_reservations_ngn"]=="750.00"
    assert rows[-1]["settled_rule_percent"]=="100.00"
    analytics.get_by_label("Analytics fixture state").select_option("invalid")
    expect(analytics.get_by_role("alert")).to_be_visible()
    expect(export).to_have_count(0)
    analytics.get_by_label("Analytics fixture state").select_option("available")
    expect(export).to_be_visible()
    analytics.get_by_label("Analytics fixture state").select_option("large")
    expect(analytics.locator(".analytics-large-remainder strong")).to_have_text("₦9,007,199,254,740,743.99")
    page.set_viewport_size({"width":320,"height":844})
    assert analytics.locator(".analytics-large-remainder").evaluate("(el)=>el.scrollWidth<=el.clientWidth+1")
    analytics.locator(".wallet-analytics").screenshot(path=str(OUT/"analytics-large-value-mobile.png"),animations="disabled")
    assert not errors,errors
    browser.close()
print("Final component browser acceptance passed; screenshots use synthetic data")
