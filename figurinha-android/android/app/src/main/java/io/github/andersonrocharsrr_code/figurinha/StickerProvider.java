package io.github.andersonrocharsrr_code.figurinha;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.UriMatcher;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.nio.charset.StandardCharsets;
import java.util.List;

/**
 * Entrega os pacotes de figurinhas ao WhatsApp (o mesmo contrato do exemplo oficial WhatsApp/stickers).
 * Os arquivos ficam em files/figurinhas/: as figurinhas (.webp), os ícones (.png) e o pacotes.json,
 * escritos pela tela do app (GaleriaPlugin).
 * Nomes com "~N" antes da extensão são cópias do mesmo arquivo (o WhatsApp pede no mínimo 3 por pacote).
 */
public class StickerProvider extends ContentProvider {

    static final String PASTA = "figurinhas";
    private static final int METADADOS = 1, METADADOS_UM = 2, FIGURINHAS = 3, ARQUIVO = 4;
    private UriMatcher rotas;
    private String autoridade;

    static String autoridade(android.content.Context c) {
        return c.getPackageName() + ".stickercontentprovider";
    }

    @Override
    public boolean onCreate() {
        autoridade = autoridade(getContext());
        rotas = new UriMatcher(UriMatcher.NO_MATCH);
        rotas.addURI(autoridade, "metadata", METADADOS);
        rotas.addURI(autoridade, "metadata/*", METADADOS_UM);
        rotas.addURI(autoridade, "stickers/*", FIGURINHAS);
        rotas.addURI(autoridade, "stickers_asset/*/*", ARQUIVO);
        return true;
    }

    private JSONArray pacotes() {
        try {
            File f = new File(new File(getContext().getFilesDir(), PASTA), "pacotes.json");
            if (!f.exists()) return new JSONArray();
            byte[] b = new byte[(int) f.length()];
            try (FileInputStream in = new FileInputStream(f)) {
                int lido = 0;
                while (lido < b.length) {
                    int n = in.read(b, lido, b.length - lido);
                    if (n < 0) break;
                    lido += n;
                }
            }
            return new JSONObject(new String(b, StandardCharsets.UTF_8)).optJSONArray("pacotes");
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    private JSONObject pacote(String id) {
        JSONArray ps = pacotes();
        if (ps == null) return null;
        for (int i = 0; i < ps.length(); i++) {
            JSONObject p = ps.optJSONObject(i);
            if (p != null && id.equals(p.optString("id"))) return p;
        }
        return null;
    }

    private static final String[] COLUNAS_PACOTE = {
        "sticker_pack_identifier", "sticker_pack_name", "sticker_pack_publisher", "sticker_pack_icon",
        "android_play_store_link", "ios_app_download_link", "sticker_pack_publisher_email",
        "sticker_pack_publisher_website", "sticker_pack_privacy_policy_website",
        "sticker_pack_license_agreement_website", "image_data_version", "whatsapp_will_not_cache_stickers",
        "animated_sticker_pack"
    };

    private void linhaPacote(MatrixCursor c, JSONObject p) {
        c.newRow()
            .add(p.optString("id"))
            .add(p.optString("nome"))
            .add(p.optString("editor"))
            .add(p.optString("icone"))
            .add("")
            .add("")
            .add("")
            .add("")
            .add("")
            .add("")
            .add(p.optString("versao", "1"))
            .add(0)
            .add(1);
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        int rota = rotas.match(uri);
        if (rota == METADADOS || rota == METADADOS_UM) {
            MatrixCursor c = new MatrixCursor(COLUNAS_PACOTE);
            if (rota == METADADOS) {
                JSONArray ps = pacotes();
                for (int i = 0; ps != null && i < ps.length(); i++) {
                    JSONObject p = ps.optJSONObject(i);
                    if (p != null) linhaPacote(c, p);
                }
            } else {
                JSONObject p = pacote(uri.getLastPathSegment());
                if (p != null) linhaPacote(c, p);
            }
            c.setNotificationUri(getContext().getContentResolver(), uri);
            return c;
        }
        if (rota == FIGURINHAS) {
            MatrixCursor c = new MatrixCursor(new String[] { "sticker_file_name", "sticker_emoji", "sticker_accessibility_text" });
            JSONObject p = pacote(uri.getLastPathSegment());
            JSONArray fs = p == null ? null : p.optJSONArray("figurinhas");
            for (int i = 0; fs != null && i < fs.length(); i++) {
                JSONObject f = fs.optJSONObject(i);
                if (f == null) continue;
                JSONArray em = f.optJSONArray("emojis");
                StringBuilder sb = new StringBuilder();
                for (int k = 0; em != null && k < em.length(); k++) {
                    if (k > 0) sb.append(',');
                    sb.append(em.optString(k));
                }
                c.newRow().add(f.optString("arquivo")).add(sb.toString()).add(f.optString("texto", ""));
            }
            c.setNotificationUri(getContext().getContentResolver(), uri);
            return c;
        }
        throw new IllegalArgumentException("Endereço desconhecido: " + uri);
    }

    @Override
    public AssetFileDescriptor openAssetFile(Uri uri, String mode) throws FileNotFoundException {
        if (rotas.match(uri) != ARQUIVO) throw new FileNotFoundException(uri.toString());
        List<String> seg = uri.getPathSegments();
        if (seg.size() != 3) throw new FileNotFoundException(uri.toString());
        String nome = seg.get(2).replaceAll("~\\d+(\\.[a-zA-Z]+)$", "$1");
        if (nome.contains("/") || nome.contains("..")) throw new FileNotFoundException(nome);
        File f = new File(new File(getContext().getFilesDir(), PASTA), nome);
        if (!f.exists()) throw new FileNotFoundException(nome);
        return new AssetFileDescriptor(ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY), 0, f.length());
    }

    @Override
    public String getType(Uri uri) {
        switch (rotas.match(uri)) {
            case METADADOS: return "vnd.android.cursor.dir/vnd." + autoridade + ".metadata";
            case METADADOS_UM: return "vnd.android.cursor.item/vnd." + autoridade + ".metadata";
            case FIGURINHAS: return "vnd.android.cursor.dir/vnd." + autoridade + ".stickers";
            case ARQUIVO: return uri.getLastPathSegment().endsWith(".png") ? "image/png" : "image/webp";
            default: return null;
        }
    }

    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String s, String[] a) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri, ContentValues v, String s, String[] a) { throw new UnsupportedOperationException(); }
}
