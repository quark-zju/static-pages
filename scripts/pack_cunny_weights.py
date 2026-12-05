"""Pack the CuNNy WGSL arrays from userscript v0.9.2 (commit 1fbfa88).

Run: git show 1fbfa88:public/userscripts/video-super-resolution.user.js |
     python3 scripts/pack_cunny_weights.py
Replace the generated packedModels block in the userscript with the output.
"""

# SPDX-License-Identifier: LGPL-3.0-or-later

import base64
import itertools
import json
import re
import struct
import sys
import textwrap
import zlib

# Map the shipped model names to the shader array names in v0.9.2.
MODEL_SOURCES = {
    "softVeryFast": "veryfastSoft",
    "dsFast": "fast",
    "ds4x12": "quality",
    "ds4x24": "ds4x24",
    "ds8x32": "ds8x32",
}


def pack_layer(shader, input_scale):
    """Read sample assignments before collecting the ordered taps for each lane."""
    output_scale = re.search(r"let outBase = .*vec2i\((\d+), (\d+)\);", shader)
    width, height = tuple(map(int, output_scale.groups())) if output_scale else (1, 1)
    lane_count = width * height
    input_width, input_height = input_scale
    lanes = range(input_width * input_height)
    if input_scale == (4, 2):
        lanes = (0, 1, 4, 5, 2, 3, 6, 7)
    taps = list(itertools.product(lanes, range(3), range(3)))
    first_layer = "fn sample_LUMA_f32" in shader
    sample_locations = {}
    kernels, biases, output_lanes = {}, {}, {}
    activations = {}

    for line in map(str.strip, shader.splitlines()):
        assignment = re.fullmatch(r"(s\d_\d_\d) = (.+);", line)
        if assignment:
            sample, expression = assignment.groups()
            if expression.startswith("tile["):
                index = int(re.fullmatch(r"tile\[tileBase \+ (\d+)u\]", expression)[1])
                lane, position = divmod(index, 100)
                y, x = divmod(position, 10)
            else:
                coords = re.findall(r"vec2i\((-?\d+), (-?\d+)\)", expression)
                x, y = (int(value) + 1 for value in coords[0])
                lane = 0
                if not first_layer:
                    assert tuple(map(int, coords[2])) == input_scale, line
                    lane_x, lane_y = map(int, coords[1])
                    lane = lane_x + input_width * lane_y
            sample_locations[sample] = (lane, y, x)
        elif line.startswith("r") and " += " in line:
            match = re.fullmatch(
                r"(r\d+) \+= (vec4h|mat4x4<f16>)\(([^)]+)\)(?: \* (s\d_\d_\d))?;",
                line,
            )
            result, constructor, weights, sample = match.groups()
            values = tuple(map(float, weights.split(",")))
            if sample:
                assert result not in biases, line
                assert constructor == ("vec4h" if first_layer else "mat4x4<f16>")
                assert len(values) == (4 if first_layer else 16), line
                kernels.setdefault(result, []).append(
                    (sample_locations[sample], values)
                )
            else:
                assert constructor == "vec4h" and len(values) == 4
                assert result not in biases, line
                biases[result] = values
        elif match := re.fullmatch(r"(r\d+) = (clamp|max)\(.*;", line):
            activations[match[1]] = match[2]
        elif line.startswith("textureStore(out_tex,"):
            match = re.fullmatch(
                r"textureStore\(out_tex, (?:outBase \+ vec2i\((\d+), (\d+)\)"
                r"|vec2i\(pixel.xy\)), vec4f\((r\d+)\)\);",
                line,
            )
            x, y, result = match.groups()
            lane = int(x or 0) + width * int(y or 0)
            assert lane not in output_lanes, line
            output_lanes[lane] = result

    results = [output_lanes[lane] for lane in range(lane_count)]
    assert set(results) == set(kernels) and biases.keys() <= kernels.keys()
    assert all([tap for tap, _ in kernels[result]] == taps for result in results)
    (activation,) = {activations.get(result, "identity") for result in results}
    # Tap-major, then output lane, then column-major matrix coefficients.
    coefficients = [
        value
        for row in zip(*(kernels[r] for r in results))
        for _, values in row
        for value in values
    ]
    coefficients.extend(
        value for result in results for value in biases.get(result, (0.0,) * 4)
    )
    coefficients.extend(({"identity": 0, "max": 1, "clamp": 2}[activation], 0, 0, 0))
    return (width, height), struct.pack(f"<{len(coefficients)}e", *coefficients)


def main(source):
    print("  const packedModels = {")
    for name, source_name in MODEL_SOURCES.items():
        block = re.search(
            rf"const {source_name}Shaders = \[\n(.*?)\n  \];", source, re.S
        )[1]
        layers = []
        data = bytearray()
        input_scale = (1, 1)
        for shader in re.findall(r"`(.*?)`", block, re.S):
            layer, weights = pack_layer(shader, input_scale)
            input_scale = layer[:2]
            layers.append(layer)
            data.extend(weights)
        compressor = zlib.compressobj(level=9, wbits=-15)
        encoded = base64.b64encode(
            compressor.compress(data) + compressor.flush()
        ).decode()
        print(f"    {name}: {{")
        print(f"      layers: {json.dumps(layers)},")
        print("      weights: `")
        print(
            textwrap.fill(
                encoded,
                width=120,
                initial_indent="        ",
                subsequent_indent="        ",
            )
        )
        print("      `,")
        print("    },")
    print("  };")


if __name__ == "__main__":
    main(sys.stdin.read())
