{
  description = "年轮 · 时间手记 — offline Web app and development environment";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";

  outputs = { self, nixpkgs }:
    let
      forLinux = nixpkgs.lib.genAttrs [ "x86_64-linux" "aarch64-linux" ];
      package = builtins.fromJSON (builtins.readFile ./package.json);
    in {
      devShells = forLinux (system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          withAndroidSdk = system == "x86_64-linux"
            && builtins.getEnv "NIXPKGS_ACCEPT_ANDROID_SDK_LICENSE" == "1";
          androidPkgs = import nixpkgs { inherit system; config.allowUnfree = true; };
          sdk = (androidPkgs.androidenv.composeAndroidPackages {
            platformVersions = [ "37.0" ];
            buildToolsVersions = [ "37.0.0" "36.0.0" ];
            toolsVersion = null;
            includeCmake = false;
          }).androidsdk;
          webTools = {
            packages = [ pkgs.nodejs_24 pkgs.chromium ];
            CHROME_BIN = "${pkgs.chromium}/bin/chromium";
            PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
          };
        in {
          default = pkgs.mkShellNoCC webTools;
          android = pkgs.mkShellNoCC {
            packages = [ pkgs.nodejs_24 pkgs.jdk21 ];
            JAVA_HOME = pkgs.jdk21.home;
            CAP_TELEMETRY_DISABLED = "1";
            # Keep the same project-local debug identity as scripts/env.ps1.
            shellHook = ''
              export ANDROID_USER_HOME="$PWD/.tools/.android"
              export GRADLE_USER_HOME="$PWD/.tools/gradle"
            '' + pkgs.lib.optionalString withAndroidSdk ''
              export ANDROID_HOME="${sdk}/libexec/android-sdk"
              export PATH="$ANDROID_HOME/build-tools/37.0.0:$ANDROID_HOME/platform-tools:$PATH"
            '';
          };
        } // pkgs.lib.optionalAttrs (system == "x86_64-linux") {
          # Keep the NixOS library patches, with the exact browser revisions
          # required by @playwright/test in package-lock.json.
          engines =
            let
              browser = name: revision: hash:
                pkgs.playwright-driver.components.${name}.overrideAttrs {
                  src = pkgs.fetchzip {
                    url = "https://cdn.playwright.dev/builds/${name}/${revision}/${name}-ubuntu-24.04.zip";
                    stripRoot = name == "firefox";
                    inherit hash;
                  };
                };
              engines = pkgs.linkFarm "nianlun-playwright-browsers" {
                firefox-1586 = browser "firefox" "1586" "sha256-3m2VVE57sXAsM256s6o75JA6Y3f8UhoKE1hHEqy1If0=";
                webkit-2405 = browser "webkit" "2405" "sha256-NXAJ1HGNwcgdZV2+xsjlWbXqbDBP7rDoF4ZVvpmecek=";
              };
            in pkgs.mkShellNoCC (webTools // {
              PLAYWRIGHT_BROWSERS_PATH = "${engines}";
              PLAYWRIGHT_HOST_PLATFORM_OVERRIDE = "ubuntu-24.04";
            });
        });

      packages = forLinux (system:
        let pkgs = nixpkgs.legacyPackages.${system};
        in {
          default = pkgs.buildNpmPackage {
            pname = package.name;
            inherit (package) version;
            src = pkgs.lib.fileset.toSource {
              root = ./.;
              fileset = pkgs.lib.fileset.unions [
                ./index.html ./package.json ./package-lock.json
                ./tsconfig.json ./tsconfig.charts.json ./vite.config.ts
                ./capacitor.config.ts ./playwright.config.ts
                ./playwright.avd.config.ts ./playwright.engines.config.ts
                ./playwright.minio.config.ts
                ./src ./public ./scripts ./tests
              ];
            };
            nodejs = pkgs.nodejs_24;
            npmDepsHash = "sha256-iOjG1ovO0VZ4kjKx8r8PPy7wveoFt2vp7RjIoOEpk4Y=";
            allowSubstitutes = false;
            doCheck = true;
            checkPhase = "npm test";
            installPhase = ''
              mkdir -p "$out"
              cp -r dist "$out/nianlun"
            '';
          };

          web-archive = pkgs.runCommand "nianlun-${package.version}-web" {
            nativeBuildInputs = [ pkgs.zip pkgs.unzip ];
          } ''
            mkdir -p "$out"
            cd ${self.packages.${system}.default}/nianlun
            archive="nianlun-${package.version}-web.zip"
            find . -type f -printf '%P\n' | LC_ALL=C sort | zip -q -X "$out/$archive" -@
            unzip -q "$out/$archive" -d "$TMPDIR/unpacked"
            diff -r . "$TMPDIR/unpacked"
            cd "$out"
            sha256sum "$archive" > "$archive.sha256"
          '';
        });

      checks = forLinux (system: { web = self.packages.${system}.default; });

      apps = forLinux (system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          site = self.packages.${system}.default;
          serve = pkgs.writeShellScript "nianlun" ''
            exec ${pkgs.nodejs_24}/bin/node ${./scripts/serve.mjs} ${site}/nianlun
          '';
        in {
          default = {
            type = "app";
            program = "${serve}";
            meta.description = "在本机预览年轮 PWA";
          };
        });
    };
}
