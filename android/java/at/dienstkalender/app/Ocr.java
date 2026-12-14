package at.dienstkalender.app;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.util.Base64;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/** Googles Texterkennung auf dem Gerät: je Zellbild (PNG als data-URL) der erkannte Text. */
final class Ocr {
    private Ocr() {}

    /** Ganzes Foto: jede erkannte Textzeile mit Lage. Darf nicht auf dem Haupt-Thread laufen. */
    static JSONArray page(String dataUrl) throws Exception {
        byte[] bytes = Base64.decode(dataUrl.substring(dataUrl.indexOf(',') + 1), Base64.DEFAULT);
        TextRecognizer recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        try {
            Text text = Tasks.await(recognizer.process(InputImage.fromBitmap(BitmapFactory.decodeByteArray(bytes, 0, bytes.length), 0)), 40, TimeUnit.SECONDS);
            JSONArray out = new JSONArray();
            for (Text.TextBlock block : text.getTextBlocks()) {
                for (Text.Line line : block.getLines()) {
                    Rect r = line.getBoundingBox();
                    if (r != null) out.put(new JSONObject().put("text", line.getText()).put("x", r.left).put("y", r.top).put("w", r.width()).put("h", r.height()));
                }
            }
            return out;
        } finally {
            recognizer.close();
        }
    }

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
