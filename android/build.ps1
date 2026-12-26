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

# Sichtbare Version (z. B. 1.0.0) steht in version.txt: vorne große Umbauten, Mitte neue Funktionen, hinten Korrekturen.
# Die interne Nummer steigt mit jedem Bau; daran erkennen Android und die App neue Versionen.
# Das Release auf GitHub heißt darum "Version 1.0.0", sein Tag bleibt "v<interne Nummer>".
$version = (Get-Content "$here\version.txt" -Raw).Trim()
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw "version.txt: $version" }
$code = [int]((Get-Date) - (Get-Date '2026-01-01')).TotalMinutes
# Bibliotheken der Texterkennung (Liste mit Prüfsummen in mlkit.txt); fehlende werden geladen
$libs = "$env:USERPROFILE\Android\dienstkalender-libs"
New-Item -ItemType Directory -Force $libs, "$out\ex", "$out\libres", "$out\apk\lib\arm64-v8a", "$out\apk\assets" | Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem
$jars = @(); $packages = @(); $libres = @()
foreach ($line in Get-Content "$here\mlkit.txt" | Where-Object { $_ -and $_ -notmatch '^#' }) {
    $hash, $url = $line -split '\s+'
    $file = "$libs\$($url.Split('/')[-1])"
    if (-not (Test-Path $file)) { Invoke-WebRequest $url -OutFile $file -UseBasicParsing }
    if ((Get-FileHash $file).Hash -ne $hash) { throw "Prüfsumme falsch: $file" }
    if ($file.EndsWith('.jar')) { $jars += $file; continue }
    $name = [IO.Path]::GetFileNameWithoutExtension($file)
    $dir = "$out\ex\$name"
    [IO.Compression.ZipFile]::ExtractToDirectory($file, $dir)
    if ((Test-Path "$dir\classes.jar") -and (Get-Item "$dir\classes.jar").Length -gt 100) { $jars += "$dir\classes.jar" }
    if (Test-Path "$dir\libs") { $jars += @(Get-ChildItem "$dir\libs\*.jar" | ForEach-Object FullName) }
    if (Test-Path "$dir\jni\arm64-v8a") { Copy-Item "$dir\jni\arm64-v8a\*.so" "$out\apk\lib\arm64-v8a" }
    if (Test-Path "$dir\assets") { Copy-Item "$dir\assets\*" "$out\apk\assets" -Recurse -Force }
    if ((Test-Path "$dir\res") -and (Get-ChildItem "$dir\res" -Recurse -File)) {
        Invoke-Tool "$bt\aapt2.exe" compile --dir "$dir\res" -o "$out\libres\$name.zip"
        $libres += "$out\libres\$name.zip"
        $packages += ([xml](Get-Content "$dir\AndroidManifest.xml" -Raw)).manifest.package
    }
}

Invoke-Tool "$bt\aapt2.exe" compile --dir "$here\res" -o "$out\res.zip"
$overlays = @($libres + "$out\res.zip" | ForEach-Object { '-R'; $_ })
Invoke-Tool "$bt\aapt2.exe" link -o "$out\base.apk" -I $android --manifest "$here\AndroidManifest.xml" --java "$out\gen" --min-sdk-version 26 --target-sdk-version 35 --version-code $code --version-name $version --auto-add-overlay --extra-packages (($packages | Sort-Object -Unique) -join ':') @overlays
$sources = @(Get-ChildItem "$here\java", "$out\gen" -Recurse -Filter *.java | ForEach-Object FullName)
Invoke-Tool "$jdk\bin\javac.exe" -encoding UTF-8 -nowarn --release 11 -classpath (($jars + $android) -join ';') -d "$out\classes" @sources
Invoke-Tool "$jdk\bin\jar.exe" cf "$out\app.jar" -C "$out\classes" .
# zu viele Dateien für eine Befehlszeile: als Liste übergeben
(@('--release', '--min-api', '26', '--lib', $android, '--output', "$out\dex") + $jars + "$out\app.jar") | Set-Content "$out\d8.txt" -Encoding Default
Invoke-Tool "$bt\d8.bat" "@$out\d8.txt"
Copy-Item "$out\dex\*.dex" "$out\apk"
# Die Oberfläche mit jar einpacken: aapt2 schreibt unter Windows Pfade mit "\", die Android nicht findet
Copy-Item -Recurse "$root\web\*" "$out\apk\assets" -Force
Invoke-Tool "$jdk\bin\jar.exe" uf "$out\base.apk" -C "$out\apk" .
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
