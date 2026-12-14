# Baut Dienstkalender.apk ohne Gradle, nur mit JDK und Android-Build-Tools.
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$root = Split-Path $here
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { "$env:USERPROFILE\Android\Sdk" }
$jdk = if ($env:JAVA_HOME) { $env:JAVA_HOME } else { (Get-ChildItem 'C:\Program Files\Eclipse Adoptium' -Directory | Select-Object -Last 1).FullName }
$env:JAVA_HOME = $jdk
$env:Path = "$jdk\bin;$env:Path"
$bt = "$sdk\build-tools\35.0.1"
$android = "$sdk\platforms\android-35\android.jar"
$out = "$here\build"
if (Test-Path $out) { Remove-Item -Recurse -Force $out }
New-Item -ItemType Directory -Force "$out\classes", "$out\dex", "$out\gen", "$out\apk" | Out-Null

function Invoke-Tool { param($exe) & $exe @args; if ($LASTEXITCODE -ne 0) { throw "$exe ist fehlgeschlagen" } }

# Versionsnummer steigt mit jedem Bau, damit Updates installiert werden können
$code = [int]((Get-Date) - (Get-Date '2026-01-01')).TotalMinutes
Invoke-Tool "$bt\aapt2.exe" compile --dir "$here\res" -o "$out\res.zip"
Invoke-Tool "$bt\aapt2.exe" link -o "$out\base.apk" -I $android --manifest "$here\AndroidManifest.xml" --java "$out\gen" --min-sdk-version 26 --target-sdk-version 35 --version-code $code --version-name "0.1.$code" "$out\res.zip"
$sources = @(Get-ChildItem "$here\java", "$out\gen" -Recurse -Filter *.java | ForEach-Object FullName)
Invoke-Tool "$jdk\bin\javac.exe" -encoding UTF-8 -nowarn --release 11 -classpath $android -d "$out\classes" @sources
$classes = @(Get-ChildItem "$out\classes" -Recurse -Filter *.class | ForEach-Object FullName)
Invoke-Tool "$bt\d8.bat" --release --min-api 26 --lib $android --output "$out\dex" @classes
Invoke-Tool "$jdk\bin\jar.exe" uf "$out\base.apk" -C "$out\dex" classes.dex
# Die Oberfläche mit jar einpacken: aapt2 schreibt unter Windows Pfade mit "\", die Android nicht findet
Copy-Item -Recurse "$root\web" "$out\apk\assets"
Invoke-Tool "$jdk\bin\jar.exe" uf "$out\base.apk" -C "$out\apk" assets
Invoke-Tool "$bt\zipalign.exe" -f -p 4 "$out\base.apk" "$out\aligned.apk"

# Signaturschlüssel einmal erzeugen und aufheben: Ohne ihn sind keine Updates möglich.
$keys = "$env:USERPROFILE\Android\dienstkalender-keys"   # dauerhaft, außerhalb des Projekts
if (-not (Test-Path "$keys\release.jks")) {
    New-Item -ItemType Directory -Force $keys | Out-Null
    $bytes = New-Object byte[] 24
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    [Convert]::ToBase64String($bytes) | Set-Content -Encoding ascii -NoNewline "$keys\password.txt"
    Invoke-Tool "$jdk\bin\keytool.exe" -genkeypair -keystore "$keys\release.jks" "-storepass:file" "$keys\password.txt" "-keypass:file" "$keys\password.txt" -alias app -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=Dienstkalender'
}
Invoke-Tool "$bt\apksigner.bat" sign --ks "$keys\release.jks" --ks-pass "file:$keys\password.txt" --out "$root\Dienstkalender.apk" "$out\aligned.apk"
Invoke-Tool "$bt\apksigner.bat" verify "$root\Dienstkalender.apk"
"Fertig: $root\Dienstkalender.apk ($([math]::Round((Get-Item "$root\Dienstkalender.apk").Length/1KB)) KB)"
