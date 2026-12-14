package at.dienstkalender.app;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;

/** Googles Texterkennung auf dem Gerät: je Zellbild (PNG als data-URL) der erkannte Text. */
final class Ocr {
    private Ocr() {}

    /** Darf nicht auf dem Haupt-Thread laufen. */
    static JSONArray read(String dataUrls) throws Exception {
        JSONArray in = new JSONArray(dataUrls), out = new JSONArray();
        TextRecognizer recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        try {
            for (int i = 0; i < in.length(); i++) {
                String url = in.getString(i);
                byte[] png = Base64.decode(url.substring(url.indexOf(',') + 1), Base64.DEFAULT);
                Bitmap cell = BitmapFactory.decodeByteArray(png, 0, png.length);
                out.put(Tasks.await(recognizer.process(InputImage.fromBitmap(cell, 0)), 20, TimeUnit.SECONDS)
                        .getText().replace("\n", " ").trim());
            }
        } finally {
            recognizer.close();
        }
        return out;
    }
}
