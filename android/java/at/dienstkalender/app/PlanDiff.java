package at.dienstkalender.app;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.zip.GZIPInputStream;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/** Geteilten Plan entschlüsseln und Änderungen in Worte fassen. Ohne Android, damit es sich am PC testen lässt. */
final class PlanDiff {
    static final int LINES = 6;

    /** Gegenstück zu seal() in sync.js: AES-GCM, darin gzip. */
    static String open(String blob, String key) throws Exception {
        String[] part = blob.split("\\.");
        Base64.Decoder b64 = Base64.getUrlDecoder();
        Cipher aes = Cipher.getInstance("AES/GCM/NoPadding");
        aes.init(Cipher.DECRYPT_MODE, new SecretKeySpec(b64.decode(key), "AES"), new GCMParameterSpec(128, b64.decode(part[0])));
        try (InputStream in = new GZIPInputStream(new ByteArrayInputStream(aes.doFinal(b64.decode(part[1]))))) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    /**
     * before/after: Tag (JJJJ-MM-TT) -> Dienste als Text. known: bis zu diesem Tag reichte der alte Plan.
     * Ein Monat, der vorher ganz leer war, ist eine Zeile.
     */
    static List<String> changes(Map<String, String> before, Map<String, String> after, String today, String known) {
        TreeSet<String> had = new TreeSet<>(), months = new TreeSet<>(), all = new TreeSet<>(before.keySet());
        for (String d : before.keySet()) had.add(d.substring(0, 7));
        all.addAll(after.keySet());
        List<String> out = new ArrayList<>();
        for (String d : all) {
            if (d.compareTo(today) < 0 || d.compareTo(known) > 0) continue;
            String a = before.getOrDefault(d, ""), b = after.getOrDefault(d, "");
            if (a.equals(b)) continue;
            LocalDate day = LocalDate.parse(d);
            if (!had.contains(d.substring(0, 7))) {
                if (months.add(d.substring(0, 7))) out.add(day.format(DateTimeFormatter.ofPattern("MMMM yyyy", new Locale("de", "AT"))) + " ist neu eingetragen");
            } else {
                String[] week = {"Mo.", "Di.", "Mi.", "Do.", "Fr.", "Sa.", "So."};
                out.add(week[day.getDayOfWeek().getValue() - 1] + ", " + day.getDayOfMonth() + "." + day.getMonthValue() + ".: " + (a.isEmpty() ? "frei" : a) + " → " + (b.isEmpty() ? "frei" : b));
            }
        }
        return out;
    }

    static String text(List<String> lines) {
        if (lines.size() <= LINES) return String.join("\n", lines);
        return String.join("\n", lines.subList(0, LINES - 1)) + "\nund " + (lines.size() - LINES + 1) + " weitere Änderungen";
    }
}
