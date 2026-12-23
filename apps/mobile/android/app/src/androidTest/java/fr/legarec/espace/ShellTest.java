package fr.legarec.espace;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.webkit.WebView;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.Until;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/** On an emulator, with the public sign-in page of espace.legarec.fr: nobody signs in, nothing is sent. */
@RunWith(AndroidJUnit4.class)
public class ShellTest {

    private static final String PAGE = "location.origin + ' ' + !!document.querySelector('input[type=password]')";
    private final UiDevice phone = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
    private ActivityScenario<MainActivity> activity;

    @Before
    public void open() throws Exception {
        activity = ActivityScenario.launch(MainActivity.class);
        waitFor(PAGE, "\"https://espace.legarec.fr true\"");
    }

    @After
    public void close() {
        phone.pressHome();
        activity.close();
    }

    @Test
    public void theRestOfCapacitorIsClosed() throws Exception {
        assertEquals("\"Files,SystemBars,WebView\"", read("Object.keys(Capacitor.Plugins).sort().join()"));
    }

    @Test
    public void aFileIsHandedToThePhone() throws Exception {
        read("void Capacitor.Plugins.Files.share({ name: '../essai.csv', type: 'text/csv', data: btoa('a;b') })");
        assertNotNull(phone.wait(Until.findObject(By.textContains("essai.csv")), 15_000));
    }

    @Test
    public void anExternalLinkLeavesTheApplication() throws Exception {
        read("void window.open('https://legarec.fr/', '_blank', 'noopener,noreferrer')");
        assertTrue(phone.wait(Until.gone(By.pkg("fr.legarec.espace")), 15_000));
    }

    @Test
    public void backLeavesTheApplicationFromItsFirstPage() {
        phone.pressBack();
        assertTrue(phone.wait(Until.gone(By.pkg("fr.legarec.espace")), 15_000));
    }

    private void waitFor(String script, String expected) throws Exception {
        String last = null;
        for (int second = 0; second < 60; second++) {
            last = read(script);
            if (expected.equals(last)) return;
            Thread.sleep(1_000);
        }
        assertEquals(expected, last);
    }

    private String read(String script) throws Exception {
        AtomicReference<String> answer = new AtomicReference<>();
        CountDownLatch done = new CountDownLatch(1);
        activity.onActivity((shown) -> {
            WebView page = shown.getBridge().getWebView();
            page.evaluateJavascript(script, (value) -> {
                answer.set(value);
                done.countDown();
            });
        });
        assertTrue(done.await(15, TimeUnit.SECONDS));
        return answer.get();
    }
}
