import subprocess, sys
cmds = [
    [sys.executable, "-m", "pip", "install", "-q", "holos-tts>=0.3", "soundfile", "sentencepiece", "ctranslate2"],
    [sys.executable, "-m", "pip", "install", "-q", "lilstressor-uk-discdepth[pytorch] @ git+https://github.com/skypro1111/lilstressor-uk-discdepth.git"],
    [sys.executable, "-m", "pip", "install", "-q", "ipa-uk @ git+https://github.com/patriotyk/ipa-uk.git"],
]
for c in cmds:
    print("RUN:", " ".join(c[3:]), flush=True)
    r = subprocess.run(c, check=False)
    print("EXIT:", r.returncode, flush=True)
print("INSTALL DONE", flush=True)
