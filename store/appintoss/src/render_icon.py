"""icon.html → 대표 아이콘(512 풀블리드) + 안드로이드 어댑티브 포그라운드(432 투명)."""
import asyncio, pathlib
from playwright.async_api import async_playwright

HERE = pathlib.Path(__file__).parent
STORE = HERE.parent
RES = pathlib.Path("/home/arcosium/projects/mtsimulator/mobile/app/src/main/res")


async def main():
    async with async_playwright() as pw:
        br = await pw.chromium.launch()
        pg = await br.new_page(viewport={"width": 700, "height": 1100}, device_scale_factor=1)
        await pg.goto((HERE / "icon.html").as_uri(), wait_until="networkidle")
        await pg.wait_for_timeout(400)
        await pg.locator("#icon512").screenshot(path=STORE / "icon_512.png")
        (RES / "drawable-xxxhdpi").mkdir(exist_ok=True)
        await pg.locator("#iconfg").screenshot(
            path=RES / "drawable-xxxhdpi/ic_launcher_foreground.png", omit_background=True)
        await br.close()
    print("icon_512.png + ic_launcher_foreground.png")


asyncio.run(main())
