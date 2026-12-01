package cn.greensteps.app;

/** Runs on a regular JDK; no Android device and no production database. */
public final class SitePolicyTest {
    private static int checks = 0;
    private static void check(boolean condition, String name) {
        if (!condition) throw new AssertionError(name);
        checks++;
    }
    public static void main(String[] args) {
        for (String url : new String[] { SitePolicy.HOME, "https://59.110.66.16:443/#shop", "https://59.110.66.16/api/auth/captcha" })
            check(SitePolicy.allows(url), "allow site: " + url);
        for (String url : new String[] { "http://59.110.66.16/", "https://59.110.66.16:4173/", "https://59.110.66.16.evil.invalid/", "https://59.110.66.16@evil.invalid/", "https://attacker@59.110.66.16/", "https://127.0.0.1/", "file:///etc/passwd", "javascript:alert(1)", "intent://59.110.66.16/", "data:text/html,hello", "https://example.com", "//59.110.66.16/", "", null })
            check(!SitePolicy.allows(url), "reject: " + url);
        check(SitePolicy.isExport("https://59.110.66.16/api/export"), "personal export");
        check(SitePolicy.isExport("https://59.110.66.16/api/admin/users/export"), "admin export");
        for (String url : new String[] { "https://59.110.66.16/api/export?url=https://evil.invalid", "https://59.110.66.16/api/export#fragment", "https://59.110.66.16/api/%65xport", "https://59.110.66.16/api/../export", "https://59.110.66.16/api/export/", "https://example.com/api/export" })
            check(!SitePolicy.isExport(url), "reject export: " + url);
        check(SitePolicy.exportFileName("https://59.110.66.16/api/export").equals("green-travel-trips.csv"), "personal filename");
        check(SitePolicy.exportFileName("https://59.110.66.16/api/admin/users/export").equals("green-travel-users.csv"), "admin filename");
        boolean invalid = false;
        try { SitePolicy.exportFileName("https://example.com/api/export"); } catch (IllegalArgumentException expected) { invalid = true; }
        check(invalid, "no filename for invalid URL");
        System.out.println(checks + " Android site/download policy checks passed.");
    }
}
