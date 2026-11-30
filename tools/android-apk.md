# 用 Android Studio 打包 APK

思路：做一个原生外壳，里面用一个 WebView 加载你的网站。
这是最省事、也最常见的做法，不需要重写任何前端代码。

> ⚠️ 前提：**网址必须是固定的**。如果用的是隧道地址（每次会变），
> 地址一变 APK 就白屏。所以建议等 Netlify 部署好，或服务器上线后再打包。

---

## 一、装 Android Studio

下载：https://developer.android.com/studio

安装时一路默认，第一次打开会下载 SDK（约 2–3 GB，需要等十几分钟）。

---

## 二、新建项目

1. 打开 Android Studio → **New Project**
2. 选 **Empty Views Activity**（不是 "Empty Activity"，那个是 Compose）
3. 填：

| 字段 | 值 |
|---|---|
| Name | 学习教练 |
| Package name | `com.zhy.studycoach` |
| Language | **Kotlin** |
| Minimum SDK | **API 24** |
| Build configuration language | Kotlin DSL |

4. Finish，等 Gradle 同步完成（第一次要几分钟）。

---

## 三、加网络权限

打开 `app/src/main/AndroidManifest.xml`，在 `<manifest>` 里加一行：

```xml
<uses-permission android:name="android.permission.INTERNET" />
```

再找到 `<application>` 标签，加两个属性：

```xml
<application
    android:usesCleartextTraffic="true"
    android:configChanges="orientation|screenSize|keyboardHidden"
    ...>
```

> `usesCleartextTraffic` 是允许 http 访问。如果你最终用的是 https，
> 可以删掉这一行，更安全。

---

## 四、替换界面

打开 `app/src/main/res/layout/activity_main.xml`，整个文件替换成：

```xml
<?xml version="1.0" encoding="utf-8"?>
<WebView xmlns:android="http://schemas.android.com/apk/res/android"
    android:id="@+id/webView"
    android:layout_width="match_parent"
    android:layout_height="match_parent" />
```

---

## 五、替换 MainActivity

打开 `MainActivity.kt`，整个文件替换成：

```kotlin
package com.zhy.studycoach

import android.annotation.SuppressLint
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {

    companion object {
        // ★★★ 部署好后，把这里改成你的固定网址 ★★★
        private const val APP_URL = "http://10.82.141.8:3000"
    }

    private lateinit var webView: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(
            WebView(this), true
        )

        webView = findViewById(R.id.webView)
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true          // 登录状态要存本地
            databaseEnabled = true
            cacheMode = WebSettings.LOAD_DEFAULT
            mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean = false                 // 所有链接都在应用内打开
        }

        webView.loadUrl(APP_URL)

        // 返回键：先返回网页上一页，退到底再退出应用
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
    }
}
```

> 如果包名不是 `com.zhy.studycoach`，第一行的 `package` 要改成你自己的。

---

## 六、让地址可以在应用里改（推荐）

隧道地址会变，每次重新打包很麻烦。加一个「长按改地址」的入口：

在 `MainActivity.kt` 里，把 `loadUrl` 那行改成：

```kotlin
webView.loadUrl(savedUrl())

// 长按页面任意位置，弹出设置地址的对话框
webView.setOnLongClickListener {
    promptUrl()
    true
}
```

然后在类里加两个方法：

```kotlin
private fun savedUrl(): String =
    getSharedPreferences("app", MODE_PRIVATE).getString("url", null) ?: APP_URL

private fun promptUrl() {
    val input = android.widget.EditText(this).apply {
        setText(savedUrl())
        setSelection(text.length)
    }
    androidx.appcompat.app.AlertDialog.Builder(this)
        .setTitle("设置网站地址")
        .setView(input)
        .setPositiveButton("保存") { _, _ ->
            val url = input.text.toString().trim()
            if (url.isNotEmpty()) {
                getSharedPreferences("app", MODE_PRIVATE)
                    .edit().putString("url", url).apply()
                webView.loadUrl(url)
            }
        }
        .setNegativeButton("取消", null)
        .show()
}
```

这样地址变了，长按改一下就行，**不用重新打包**。

---

## 七、改图标（可选）

`app/src/main/res/mipmap-*` 里是默认的绿色安卓机器人。

想换成自己的：右键 `res` → **New → Image Asset** → 选你的图标图片（可以用
`public/icons/icon-512.png`）→ 一路 Next。

---

## 八、打包

**方式一（最快，调试用）**

菜单 **Build → Build App Bundle(s) / APK(s) → Build APK(s)**

完成后右下角会弹一个提示，点 **locate** 打开文件夹，路径是：

```
app/build/outputs/apk/debug/app-debug.apk
```

**方式二（正式签名，可选）**

菜单 **Build → Generate Signed Bundle / APK → APK**，
第一次会让你创建一个 keystore（记好密码和文件位置）。
签名后的包体积更小、也更像正式应用。

---

## 九、装到手机

1. 把 `app-debug.apk` 传到手机（微信文件传输、数据线都行）
2. 手机上点开安装，会提示「未知来源」→ 允许
3. 桌面出现图标，打开就是你的网站

---

## 十、注意事项

| 问题 | 说明 |
|---|---|
| APK 打开白屏 | 网址写错了，或服务器没开 |
| 登录后跳回登录页 | WebView 的 Cookie 没开（上面代码已经处理） |
| 地址一变就失效 | 把 `APP_URL` 改成固定的部署地址，重新打包 |
| 装不上 | 手机要允许"安装未知应用" |
| 老师问"这是原生应用吗" | 老实说：是 WebView 外壳，核心是网页 |

---

## 十一、为什么这样做就够了

老师要 APK，本质是要一个**能装到手机上的东西**。

WebView 外壳能满足：

- 桌面有图标
- 全屏打开、没有地址栏
- 能离线打开壳（内容还是需要网络）

代价是：它本质还是网页，**没有真正离线能力**。如果老师追问，就说明白——
这是一个"包装成 App 的网页"，对课程作品来说完全合理。
