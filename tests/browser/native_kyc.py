"""Real NativeKyc component, synthetic camera and local-only mock transport."""
import json
import os
from pathlib import Path
OUT=Path(os.environ.get('PAYSPLIT_VISUAL_EVIDENCE','/tmp/paysplit-visual-evidence'))
OUT.mkdir(parents=True,exist_ok=True)
from playwright.sync_api import sync_playwright, expect
from contrast import assert_contrast
BASE = "http://127.0.0.1:4173"
with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
    context = browser.new_context(viewport={"width":390,"height":844}, service_workers="block")
    context.grant_permissions(["camera"], origin=BASE)
    context.add_init_script("""(() => {
      const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      window.fixtureTracks = [];
      window.denyCamera = false;
      navigator.mediaDevices.getUserMedia = async options => {
        if (window.denyCamera) throw new DOMException('Denied','NotAllowedError');
        const s = await get(options);
        window.fixtureTracks.push(...s.getTracks());
        return s;
      };
    })()""")
    page = context.new_page()
    errors, external, verifies, recovers = [], [], [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    state = {"available":False,"state":"new","fail":False,"reason":"native_disabled"}
    def intercept(route):
        req = route.request
        if not req.url.startswith(BASE + "/"):
            external.append(req.url); route.abort(); return
        if req.url != BASE + "/api/kyc":
            route.continue_(); return
        body = req.post_data_json
        def send(data,status=200):
            route.fulfill(status=status,content_type="application/json",body=json.dumps(data))
        if body["action"]=="status":
            send({"available":state["available"],"state":state["state"],"reason":state["reason"],**({"sandboxTestIdentities":{"bvn":"22222222222","nin":"70123456789"}} if state["available"] and state.get("test_ids",True) else {})})
        elif body["action"]=="verify":
            assert body["consent"] is True and body["method"]=="nin" and body["number"]=="70123456789"
            assert body["image"].startswith("/9j/") and len(body["image"])<900000
            verifies.append(body["action"])
            if state["fail"]:
                state["state"]="verified"
                send({"message":"Provisioning response unavailable"},503)
            else:
                state["state"]="complete"
                send({"available":True,"state":"complete"})
        elif body["action"]=="recover":
            assert set(body)=={"action"}
            recovers.append(body["action"])
            state["state"]="complete"
            send({"available":True,"state":"complete"})
        else:
            send({},400)
    context.route("**/*",intercept)
    page.goto(BASE+"/tests/browser/native-kyc.html")
    expect(page.get_by_text("In-app verification is currently unavailable",exact=False)).to_be_visible()
    expect(page.get_by_text("Hosted verification fallback")).to_have_count(0)
    state["reason"]="hosted_existing"
    page.get_by_role("button",name="Retry availability").click()
    expect(page.get_by_text("An earlier hosted verification attempt is saved.",exact=False)).to_be_visible()
    expect(page.get_by_text("Hosted verification fallback")).to_be_visible()
    state["available"]=True
    page.reload()
    expect(page.get_by_role("heading",name="Identity verification · Step 2 of 3")).to_be_visible()
    expect(page.locator(".kyc-steps [aria-current=step]")).to_contain_text("Identity Verification")
    for width in [320,390,768,1440]:
        page.set_viewport_size({"width":width,"height":951})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), width
        expect(page.get_by_text("International ID",exact=True)).to_be_visible()
    assert_contrast(page.locator(".kyc-form-heading p"))
    assert_contrast(page.locator(".kyc-consent"))
    page.screenshot(path=str(OUT/"kyc-identity-desktop.png"),full_page=True,animations="disabled")
    page.set_viewport_size({"width":390,"height":844})
    page.screenshot(path=str(OUT/"kyc-identity-mobile.png"),full_page=True,animations="disabled")
    cont=page.get_by_role("button",name="Continue to biometrics")
    expect(cont).to_be_disabled()
    page.get_by_role("button",name="Use sandbox test BVN").click()
    expect(page.get_by_label("BVN test number")).to_have_value("22222222222")
    expect(cont).to_be_disabled()
    page.get_by_role("radio",name="NIN").check()
    field=page.get_by_label("NIN test number")
    expect(field).to_have_value("")
    page.get_by_role("button",name="Use sandbox test NIN").click()
    expect(field).to_have_value("70123456789")
    expect(cont).to_be_disabled()
    page.get_by_role("checkbox").check()
    expect(cont).to_be_enabled()
    assert_contrast(cont)
    cont.click()
    expect(page.locator(".kyc-steps [aria-current=step]")).to_contain_text("Biometrics / Liveness")
    page.screenshot(path=str(OUT/"kyc-biometrics-mobile.png"),full_page=True,animations="disabled")
    auto=page.get_by_role("checkbox",name="Automatically capture and verify when ready")
    expect(auto).to_be_checked()
    auto.uncheck()
    page.evaluate("window.denyCamera = true")
    page.get_by_role("button",name="Enable camera").click()
    expect(page.get_by_role("alert")).to_contain_text("Camera access")
    page.evaluate("window.denyCamera = false")
    page.get_by_role("button",name="Enable camera").click()
    page.wait_for_function("document.querySelector('video')?.videoWidth > 0")
    capture=page.get_by_role("button",name="Capture and verify")
    page.evaluate("window.fixtureFaces=[]")
    expect(page.locator(".camera-guidance")).to_contain_text("Move your face inside the oval")
    expect(capture).to_be_disabled()
    page.evaluate("window.fixtureFaces=[{x:.31,y:.35,width:.18,height:.2}]")
    expect(page.locator(".camera-guidance")).to_contain_text("Move closer")
    page.evaluate("window.fixtureFaces=[{x:.5,y:.23,width:.38,height:.54}]")
    expect(page.locator(".camera-guidance")).to_contain_text("Move your face right")
    page.evaluate("window.fixtureFaces=[{x:.31,y:.23,width:.38,height:.54},{x:.1,y:.2,width:.2,height:.4}]")
    expect(page.locator(".camera-guidance")).to_contain_text("Only one person")
    page.evaluate("delete window.fixtureFaces")
    expect(page.locator(".camera-guidance")).to_contain_text("ready to capture")
    expect(capture).to_be_enabled()
    page.screenshot(path=str(OUT/"kyc-camera-enabled-mobile.png"),full_page=True,animations="disabled")
    page.get_by_role("button",name="Back").click()
    page.wait_for_function("window.fixtureTracks.length > 0 && window.fixtureTracks.every(t=>t.readyState==='ended')")
    cont.click()
    page.get_by_role("button",name="Enable camera").click()
    page.wait_for_function("document.querySelector('video')?.videoWidth > 0")
    page.get_by_role("button",name="Toggle fixture").click()
    page.wait_for_function("window.fixtureTracks.every(t=>t.readyState==='ended')")
    page.get_by_role("button",name="Toggle fixture").click()
    expect(page.get_by_role("heading",name="Identity verification · Step 2 of 3")).to_be_visible()
    page.get_by_role("radio",name="NIN").check()
    page.get_by_label("NIN test number").fill("70123456789")
    page.get_by_role("checkbox").check()
    cont.click()
    page.get_by_role("button",name="Enable camera").click()
    page.wait_for_function("document.querySelector('video')?.videoWidth > 0")
    state["fail"]=True
    expect(page.locator(".camera-guidance")).to_contain_text("capturing in")
    page.evaluate("window.fixtureFaces=[]")
    expect(page.locator(".camera-guidance")).to_contain_text("Move your face inside the oval")
    page.wait_for_timeout(2300)
    assert len(verifies)==0
    page.evaluate("delete window.fixtureFaces")
    expect(page.locator(".camera-guidance")).to_contain_text("capturing in")
    page.screenshot(path=str(OUT/"kyc-auto-capture-mobile.png"),full_page=True,animations="disabled")
    # No capture button click: the stable countdown must submit exactly once.
    expect(page.get_by_role("button",name="Recover salary account")).to_be_visible()
    assert len(verifies)==1
    page.wait_for_timeout(2300)
    assert len(verifies)==1
    page.wait_for_function("window.fixtureTracks.every(t=>t.readyState==='ended')")
    page.get_by_role("button",name="Recover salary account").click()
    expect(page.get_by_text("Salary account ready. Refreshing…")).to_be_visible()
    assert len(recovers)==1 and len(verifies)==1
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    # Exercise the real same-origin MediaPipe model on the fake camera, without provider submission.
    state.update({"available":True,"state":"new","fail":False})
    page.goto(BASE+"/tests/browser/native-kyc.html?real")
    page.get_by_role("radio",name="NIN").check()
    page.get_by_label("NIN test number").fill("70123456789")
    page.get_by_role("checkbox").check()
    page.get_by_role("button",name="Continue to biometrics").click()
    page.get_by_role("button",name="Enable camera").click()
    expect(page.locator(".camera-guidance")).to_contain_text("Move your face inside the oval",timeout=25000)
    expect(page.get_by_role("button",name="Capture and verify")).to_be_disabled()
    page.get_by_role("button",name="Stop camera").click()
    page.wait_for_function("window.fixtureTracks.every(t=>t.readyState==='ended')")
    assert len(verifies)==1 and len(recovers)==1
    state["test_ids"]=False
    page.reload()
    expect(page.get_by_role("heading",name="Identity verification · Step 2 of 3")).to_be_visible()
    expect(page.get_by_role("button",name="Use sandbox test BVN")).to_have_count(0)
    assert not errors, errors
    assert not external, external
    context.close()
    browser.close()
print("Native KYC browser acceptance passed (synthetic camera; no external requests)")
