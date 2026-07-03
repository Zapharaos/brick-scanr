<?xml version="1.0" encoding="UTF-8"?>
<!--
  Feuille de style pour rendre `sitemap.xml` lisible dans un navigateur (table
  HTML au lieu du XML brut). Purement cosmétique : les crawlers ignorent le XSL.
  Servie à la racine via `angular.json` (glob sitemap.xsl). Nécessite que le
  serveur renvoie sitemap.xml avec un type XML (application/xml / text/xml).
-->
<xsl:stylesheet version="1.0"
  xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:s="http://www.sitemaps.org/schemas/sitemap/0.9"
  xmlns:xhtml="http://www.w3.org/1999/xhtml">
  <xsl:output method="html" version="1.0" encoding="UTF-8" indent="yes"/>

  <xsl:template match="/">
    <html lang="en">
      <head>
        <meta charset="UTF-8"/>
        <meta name="viewport" content="width=device-width, initial-scale=1"/>
        <title>BrickScanr - Sitemap</title>
        <link rel="icon" type="image/svg+xml" href="/assets/img/logo.svg"/>
        <link rel="icon" type="image/png" sizes="192x192" href="/assets/img/icon-192.png"/>
        <style>
          :root { color-scheme: light; }
          body {
            margin: 0;
            padding: 40px 24px;
            font-family: 'Nunito Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            background: #FFFCF3;
            color: #1c1917;
          }
          .wrap { max-width: 1100px; margin: 0 auto; }
          h1 { font-size: 26px; font-weight: 800; margin: 0 0 4px; }
          .sub { color: #78716c; font-size: 14px; margin: 0 0 24px; }
          .count { color: #1c1917; font-weight: 700; }
          .bar { height: 5px; width: 56px; background: #FFCB0D; border-radius: 3px; margin: 14px 0 24px; }
          table { width: 100%; border-collapse: collapse; font-size: 14px; }
          thead th {
            text-align: left; text-transform: uppercase; letter-spacing: .04em;
            font-size: 11px; color: #78716c; padding: 10px 12px;
            border-bottom: 2px solid #FFDB58;
          }
          tbody td { padding: 10px 12px; border-bottom: 1px solid #efe9d8; vertical-align: top; }
          tbody tr:hover { background: #fff8e0; }
          a { color: #8a6d00; text-decoration: none; word-break: break-all; }
          a:hover { text-decoration: underline; }
          .num { color: #78716c; white-space: nowrap; }
        </style>
      </head>
      <body>
        <div class="wrap">
          <h1>BrickScanr - Sitemap</h1>
          <p class="sub">
            <span class="count"><xsl:value-of select="count(s:urlset/s:url)"/></span> URLs.
            This XML sitemap is meant for search engines.
          </p>
          <div class="bar"></div>
          <table>
            <thead>
              <tr>
                <th>URL</th>
                <th>Last modified</th>
                <th>Change freq.</th>
                <th>Priority</th>
              </tr>
            </thead>
            <tbody>
              <xsl:for-each select="s:urlset/s:url">
                <tr>
                  <td>
                    <a href="{s:loc}"><xsl:value-of select="s:loc"/></a>
                  </td>
                  <td class="num"><xsl:value-of select="s:lastmod"/></td>
                  <td class="num"><xsl:value-of select="s:changefreq"/></td>
                  <td class="num"><xsl:value-of select="s:priority"/></td>
                </tr>
              </xsl:for-each>
            </tbody>
          </table>
        </div>
      </body>
    </html>
  </xsl:template>
</xsl:stylesheet>
