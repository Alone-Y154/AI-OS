set shell := ["sh", "-cu"]
set windows-shell := ["powershell.exe", "-NoLogo", "-Command"]

install:
    npm install

dev:
    npm run dev

demo:
    npm run demo

check:
    npm run check

clean:
    npm run clean --workspaces --if-present
