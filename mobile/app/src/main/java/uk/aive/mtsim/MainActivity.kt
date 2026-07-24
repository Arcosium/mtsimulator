package uk.aive.mtsim

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import uk.aive.mtsim.databinding.ActivityMainBinding

/**
 * mtsimulator.ai-ve.uk (MT 시뮬레이터)를 감싸는 WebView 셸.
 *
 * 의도적으로 **얇게** 짰다 — 화면·기능은 전부 웹(webapp/static/)에서 오므로, 웹을 고치면
 * 앱을 다시 빌드하지 않아도 그대로 반영된다. 앱이 더하는 건 껍데기뿐이다:
 * 당겨서 새로고침 · 상단 진행바 · 오프라인 화면 · 뒤로가기 2번 종료 · 외부링크 분리.
 */
class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private var isPageLoaded = false

    private var lastBackPressTime: Long = 0L
    private var backPressToast: Toast? = null

    companion object {
        private const val WEB_URL = "https://mtsimulator.ai-ve.uk"
        private const val HOST = "mtsimulator.ai-ve.uk"
        private const val KEY_URL = "current_url"
        private const val BACK_EXIT_WINDOW_MS = 2000L
        private const val NAVY = "#0b0710"      // 포차 다크 (시스템 바 배경)
        private const val PAGE_BG = "#0b0710"   // 웹 본문 배경 (다크)
        private const val BLUE = "#ffb347"      // 네온 앰버 (당겨서 새로고침 스피너)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        val splashScreen = installSplashScreen()
        splashScreen.setKeepOnScreenCondition { !isPageLoaded }

        super.onCreate(savedInstanceState)
        setupEdgeToEdge()

        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)
        applySystemBarInsets()

        setupWebView()
        setupPullToRefresh()
        setupBackNavigation()
        binding.btnRetry.setOnClickListener {
            if (isNetworkAvailable()) { hideErrorState(); loadUrl(WEB_URL) }
        }

        val urlToLoad = savedInstanceState?.getString(KEY_URL) ?: WEB_URL
        if (isNetworkAvailable()) loadUrl(urlToLoad) else showErrorState()
    }

    private fun setupEdgeToEdge() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.parseColor(NAVY)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = false      // 헤더가 네이비 — 상태바 아이콘은 흰색
            isAppearanceLightNavigationBars = false
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
    }

    /**
     * edge-to-edge 를 켰으면 누군가는 인셋을 소비해야 한다 — 아무도 안 하면 WebView 가 상태바
     * 아래로 파고들어 웹 헤더가 시계·배터리와 겹친다. 루트에 패딩으로 물려 WebView·
     * 프로그레스바·에러화면이 한꺼번에 시스템 바(+노치)를 피하게 한다.
     */
    private fun applySystemBarInsets() {
        ViewCompat.setOnApplyWindowInsetsListener(binding.root) { v, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        ViewCompat.requestApplyInsets(binding.root)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        binding.webView.apply {
            setBackgroundColor(Color.parseColor(PAGE_BG))
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true        // 찜 목록·클라이언트 ID가 localStorage에 산다
                useWideViewPort = true
                loadWithOverviewMode = true
                setSupportZoom(false)
                builtInZoomControls = false
                displayZoomControls = false
                cacheMode = WebSettings.LOAD_DEFAULT
                userAgentString = "$userAgentString MTSimApp/1.0"
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            }
            CookieManager.getInstance().let {
                it.setAcceptCookie(true)
                it.setAcceptThirdPartyCookies(this, true)
            }
            webViewClient = AppWebViewClient()
            webChromeClient = AppChromeClient()
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER
        }
    }

    /**
     * 당겨서 새로고침. **웹뷰가 최상단일 때만** 켠다 — 아니면 축제 목록을 위로 스크롤하려는
     * 제스처가 매번 새로고침으로 먹힌다.
     */
    private fun setupPullToRefresh() {
        binding.swipeRefresh.apply {
            setColorSchemeColors(Color.parseColor(BLUE))
            setProgressBackgroundColorSchemeColor(Color.parseColor("#ffffff"))
            setOnRefreshListener { binding.webView.reload() }
        }
        binding.webView.setOnScrollChangeListener { _, _, scrollY, _, _ ->
            binding.swipeRefresh.isEnabled = scrollY == 0
        }
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (binding.webView.canGoBack()) { binding.webView.goBack(); return }
                val now = System.currentTimeMillis()
                if (now - lastBackPressTime <= BACK_EXIT_WINDOW_MS) {
                    backPressToast?.cancel(); finish(); return
                }
                lastBackPressTime = now
                backPressToast?.cancel()
                backPressToast = Toast.makeText(
                    this@MainActivity, "한 번 더 누르면 종료됩니다", Toast.LENGTH_SHORT
                ).also { it.show() }
            }
        })
    }

    private fun loadUrl(url: String) {
        binding.errorContainer.visibility = View.GONE
        binding.webView.visibility = View.VISIBLE
        binding.webView.loadUrl(url)
    }

    private fun showErrorState() {
        binding.webView.visibility = View.GONE
        binding.errorContainer.visibility = View.VISIBLE
        binding.progressBar.visibility = View.GONE
        binding.swipeRefresh.isRefreshing = false
    }

    private fun hideErrorState() {
        binding.errorContainer.visibility = View.GONE
        binding.webView.visibility = View.VISIBLE
    }

    private fun isNetworkAvailable(): Boolean {
        val cm = getSystemService(ConnectivityManager::class.java)
        val network = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(network) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(KEY_URL, binding.webView.url)
        binding.webView.saveState(outState)
    }

    override fun onRestoreInstanceState(savedInstanceState: Bundle) {
        super.onRestoreInstanceState(savedInstanceState)
        binding.webView.restoreState(savedInstanceState)
    }

    inner class AppWebViewClient : WebViewClient() {
        override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
            super.onPageStarted(view, url, favicon)
            binding.progressBar.visibility = View.VISIBLE
        }

        override fun onPageFinished(view: WebView?, url: String?) {
            super.onPageFinished(view, url)
            isPageLoaded = true
            binding.progressBar.visibility = View.GONE
            binding.swipeRefresh.isRefreshing = false
            CookieManager.getInstance().flush()
        }

        override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
            val url = request?.url?.toString() ?: return false
            if (url.contains(HOST)) return false
            try {                                   // 외부 링크(지도·관광지)는 시스템 브라우저로
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
            } catch (_: Exception) { /* 핸들러 없는 URL 무시 */ }
            return true
        }

        override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
            super.onReceivedError(view, request, error)
            if (request?.isForMainFrame == true) showErrorState()
        }
    }

    inner class AppChromeClient : WebChromeClient() {
        override fun onProgressChanged(view: WebView?, newProgress: Int) {
            super.onProgressChanged(view, newProgress)
            binding.progressBar.progress = newProgress
            if (newProgress >= 100) binding.progressBar.visibility = View.GONE
        }
    }
}
