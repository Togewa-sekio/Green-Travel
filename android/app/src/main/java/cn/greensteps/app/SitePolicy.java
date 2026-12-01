package cn.greensteps.app;

import java.net.URI;
import java.net.URISyntaxException;

/** Pure policy shared by WebView navigation and authenticated CSV downloads. */
public final class SitePolicy {
    public static final String HOME = "https://59.110.66.16/";
    public static final int MAX_EXPORT_BYTES = 8 * 1024 * 1024;

    private SitePolicy() {}

    public static boolean allows(String value) {
        if (value == null) return false;
        try {
            URI uri = new URI(value);
            return "https".equalsIgnoreCase(uri.getScheme())
                && "59.110.66.16".equals(uri.getHost())
                && (uri.getPort() == -1 || uri.getPort() == 443)
                && uri.getRawUserInfo() == null;
        } catch (URISyntaxException error) {
            return false;
        }
    }

    public static boolean isExport(String value) {
        if (!allows(value)) return false;
        URI uri = URI.create(value);
        return uri.getRawQuery() == null && uri.getRawFragment() == null
            && ("/api/export".equals(uri.getRawPath())
                || "/api/admin/users/export".equals(uri.getRawPath()));
    }

    public static String exportFileName(String value) {
        if (!isExport(value)) throw new IllegalArgumentException("Invalid export URL");
        return value.endsWith("/users/export") ? "green-travel-users.csv" : "green-travel-trips.csv";
    }
}
