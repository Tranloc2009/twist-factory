
import base64
import io
import json
import sys
import wave

from piper import PiperVoice, SynthesisConfig

voice = PiperVoice.load(sys.argv[1], use_cuda=False)

for line in sys.stdin:
    try:
        request = json.loads(line)
        config = SynthesisConfig(
            length_scale=request["pace"],
            noise_scale=0.65,
            noise_w_scale=request["variation"],
            normalize_audio=True,
        )
        output = io.BytesIO()
        with wave.open(output, "wb") as wav:
            voice.synthesize_wav(request["text"], wav, syn_config=config)
        result = {"wav": base64.b64encode(output.getvalue()).decode("ascii")}
    except Exception as error:
        result = {"error": str(error)}
    print(json.dumps(result), flush=True)
