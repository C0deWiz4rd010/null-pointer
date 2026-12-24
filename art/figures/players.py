"""The five kernel modules."""
from kit import *


def netfilter():
    """A stout gatekeeper: a barred gate for a body, a tower shield and a packet hammer."""
    z = base('player')
    for x in (-0.17, 0.17):
        cyl(0.11, 0.22, (x, 0.02, z + 0.11), 'steel_dark', 0.02)
        box((0.24, 0.32, 0.1), (x, -0.04, z + 0.05), 'patina_dark', 0.04)
    body = group((0, 0, z + 0.22))
    box((0.74, 0.46, 0.66), (0, 0, 0.33), 'patina', 0.09, parent=body)
    box((0.5, 0.06, 0.44), (0, -0.22, 0.31), 'black', 0.03, parent=body)
    for x in (-0.16, -0.055, 0.055, 0.16):
        cyl(0.026, 0.44, (x, -0.255, 0.31), 'gold', 0, parent=body)
    for h in (0.2, 0.42):
        box((0.5, 0.035, 0.035), (0, -0.265, h), 'gold', 0.01, parent=body)
    # head: a helmet with one visor slit
    head = group((0, -0.02, 0.68))
    head.parent = body
    cyl(0.27, 0.3, (0, 0, 0.16), 'patina', 0.06, parent=head)
    cyl(0.29, 0.07, (0, 0, 0.05), 'gold', 0.02, parent=head)
    box((0.4, 0.1, 0.1), (0, -0.215, 0.18), 'black', 0.03, parent=head)
    for x in (-0.09, 0.09):
        ball(0.048, (x, -0.262, 0.18), 'glow_mint', parent=head)
    box((0.06, 0.4, 0.12), (0, 0.0, 0.34), 'red', 0.03, parent=head)
    # shoulders and arms
    for x in (-0.42, 0.42):
        ball(0.16, (x, 0, 0.55), 'patina_dark', parent=body)
        torus(0.13, 0.025, (x, 0, 0.55), 'gold', (0, 90, 0), parent=body)
    tube([(-0.44, 0, 0.5), (-0.56, -0.1, 0.34), (-0.5, -0.3, 0.28)], 0.075, 'steel_dark', parent=body)
    tube([(0.44, 0, 0.5), (0.58, -0.06, 0.36), (0.6, -0.22, 0.4)], 0.075, 'steel_dark', parent=body)
    # shield
    shield = group((-0.46, -0.4, 0.3), rot=(8, 0, -14))
    shield.parent = body
    prism([(-0.25, -0.34), (0, -0.46), (0.25, -0.34), (0.25, 0.32), (0, 0.38), (-0.25, 0.32)], 0.08, (0, 0.04, 0), 'gold', 0.03, rot=(90, 0, 0), parent=shield)
    prism([(-0.19, -0.28), (0, -0.38), (0.19, -0.28), (0.19, 0.26), (0, 0.31), (-0.19, 0.26)], 0.06, (0, -0.02, 0), 'patina_dark', 0.02, rot=(90, 0, 0), parent=shield)
    box((0.09, 0.05, 0.36), (0, -0.09, 0), 'silk', 0.02, parent=shield)
    box((0.26, 0.05, 0.09), (0, -0.09, 0.05), 'silk', 0.02, parent=shield)
    # hammer: a stamp that says DROP
    hammer = group((0.6, -0.24, 0.42), rot=(12, 14, 0))
    hammer.parent = body
    cyl(0.035, 0.95, (0, 0, 0.12), 'brass', 0, parent=hammer)
    box((0.42, 0.24, 0.24), (0, 0, 0.6), 'steel', 0.05, parent=hammer)
    box((0.05, 0.26, 0.26), (-0.12, 0, 0.6), 'gold', 0.01, parent=hammer)
    box((0.05, 0.26, 0.26), (0.12, 0, 0.6), 'gold', 0.01, parent=hammer)




FIGURES = {'netfilter': netfilter}
