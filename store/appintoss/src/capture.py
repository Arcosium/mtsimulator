"""MT 시뮬레이터 실화면 캡처 (앱인토스 스크린샷 소재)."""
import asyncio, pathlib, sys
from playwright.async_api import async_playwright

OUT = pathlib.Path(__file__).parent / "shots"
OUT.mkdir(parents=True, exist_ok=True)
URL = "http://127.0.0.1:8640/"
W, H = 1300, 640


async def main():
    async with async_playwright() as pw:
        br = await pw.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader",
                                            "--enable-unsafe-swiftshader"])
        pg = await br.new_page(viewport={"width": W, "height": H}, device_scale_factor=1)
        pg.on("console", lambda m: m.type == "error" and print("JSERR", m.text))
        await pg.goto(URL, wait_until="networkidle")
        await pg.wait_for_timeout(2500)

        # 19세 고지 모달 닫기
        if await pg.locator("#modal-help:not(.hidden)").count():
            await pg.click("#help-close")
            await pg.wait_for_timeout(400)

        await pg.fill("#inp-name", "현호")
        await pg.click("#char-grid > *:nth-child(2)")
        await pg.wait_for_timeout(600)
        await pg.screenshot(path=OUT / "L_lobby.png")

        # 랭킹 모달
        await pg.click("#btn-rank"); await pg.wait_for_timeout(1200)
        await pg.screenshot(path=OUT / "L_rank.png")
        await pg.click("#help-close"); await pg.wait_for_timeout(400)

        # 규칙 모달
        await pg.click("#btn-rules"); await pg.wait_for_timeout(800)
        await pg.screenshot(path=OUT / "L_rules.png")
        await pg.click("#help-close"); await pg.wait_for_timeout(400)

        # 솔로 시작
        await pg.click("#btn-solo")
        await pg.wait_for_timeout(1500)

        n = 0
        for i in range(120):          # 약 3분
            # 게임 선택창이 뜨면 아무거나 고른다
            gs = pg.locator("#game-select:not(.hidden) #game-grid button")
            if await gs.count():
                await pg.screenshot(path=OUT / f"L_select_{n:02d}.png")
                await gs.nth(i % await gs.count()).click()
                await pg.wait_for_timeout(900)
                n += 1
                continue
            ap = pg.locator("#action-panel:not(.hidden) .ap-btns button")
            cnt = await ap.count()
            if cnt:
                await pg.screenshot(path=OUT / f"L_play_{n:03d}.png"); n += 1
                await pg.wait_for_timeout(250)
                try:
                    await ap.nth(i % cnt).click(timeout=1500)
                except Exception:
                    pass
            else:
                if i % 3 == 0:
                    await pg.screenshot(path=OUT / f"L_scene_{n:03d}.png"); n += 1
            await pg.wait_for_timeout(1400)

        await br.close()
    print("frames:", len(list(OUT.glob("*.png"))))


asyncio.run(main())
