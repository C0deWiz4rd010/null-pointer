"""blender -b --factory-startup -P art/render_one.py -- <out folder> <samples> <name> ..."""
import importlib
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, 'figures')]

import kit  # noqa: E402

FIGURE_MODULES = [f[:-3] for f in sorted(os.listdir(os.path.join(HERE, 'figures'))) if f.endswith('.py')]


def figures():
    found = {}
    for name in FIGURE_MODULES:
        found.update(importlib.import_module(name).FIGURES)
    return found


def main():
    out, samples, *names = sys.argv[sys.argv.index('--') + 1:]
    os.makedirs(out, exist_ok=True)
    models = figures()
    for name in names:
        kit.reset()
        if name in models:
            models[name]()
            kit.lights()
            # On screen the figure stands 0.62 above the lower edge: room for the base and its shadow.
            kit.camera(2.4, 2.7, (0, 0, (2.7 / 2 - 0.62) / kit.HEIGHT))
        else:
            importlib.import_module('board').build(name)
        kit.render(os.path.join(out, f'{name}.webp'), int(samples))
        print('DONE', name)


main()
