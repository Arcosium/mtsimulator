"""assets.html 의 각 블록을 정확한 픽셀 크기로 PNG 출력."""
import asyncio, pathlib
from playwright.async_api import async_playwright

HERE = pathlib.Path(__file__).parent
OUT = HERE.parent
OUT.mkdir(parents=True, exist_ok=True)

JOBS = {
    "logo-light": "logo_light_600.png",
    "logo-dark":  "logo_dark_600.png",
    "thumb":      "thumbnail_1932x828.png",
    "thumb-sm":   "thumbnail_1024x578.png",
    "port1":      "screenshot_portrait_1_636x1048.png",
    "port2":      "screenshot_portrait_2_636x1048.png",
    "port3":      "screenshot_portrait_3_636x1048.png",
    "port4":      "screenshot_portrait_4_636x1048.png",
}


async def main():
    async with async_playwright() as pw:
        br = await pw.chromium.launch()
        pg = await br.new_page(viewport={"width": 2100, "height": 1200}, device_scale_factor=1)
        await pg.goto((HERE / "assets.html").as_uri(), wait_until="networkidle")
        await pg.wait_for_timeout(800)
        for sel, name in JOBS.items():
            await pg.locator(f"#{sel}").screenshot(path=OUT / name)
            print(name)
        await br.close()


asyncio.run(main())
