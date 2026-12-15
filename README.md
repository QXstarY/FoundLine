# FoundLine

**Closed-Loop 3D Line Mapping with Foundation-Model Priors**

AAAI 2027 · Main Technical Track

Xingyu Qian, Hainan Cui, Mengqi Rong, Yabin Peng, Shuhan Shen

[Project page](https://qxstary.github.io/FoundLine/) · [Paper abstract](https://qxstary.github.io/FoundLine/#abstract) · [Interactive results](https://qxstary.github.io/FoundLine/#results) · [Quantitative results](https://qxstary.github.io/FoundLine/#quantitative-results) · [Code repository](https://github.com/3dv-casia/FoundLine) · [BibTeX](https://qxstary.github.io/FoundLine/#bibtex)

This repository contains the static project page for FoundLine. The implementation is maintained separately in [3dv-casia/FoundLine](https://github.com/3dv-casia/FoundLine).

## Interactive results

Choose Hypersim 006, ShopFacade, Caterpillar, Church or Aachen. Drag to rotate, scroll to zoom and right-drag to pan. Switch between the five reconstruction stages to compare them from the same viewpoint. The **Layers** menu controls the point cloud, planes, line groups and stroke width.

**Photo overlay** projects the geometry into the calibrated input image. Drag the divider to compare the two sides. Orange marks augmented tracks, including new lines and updates to existing lines. Projected geometry may be occluded in the photograph.

The viewer loads the glTF files under `assets/recon/` on demand. Each scene uses `map.bin` for the line and plane geometry and `points.bin` for a subset of SfM points. Aachen opens on the local facade. Choose **Full area** in 3D view to explore the wider reconstruction.

## Quantitative results

The mapping table compares length recall and inlier percentage at 5 mm on Hypersim and Tanks and Temples. Select DeepLSD, LSD or ScaleLSD to change the detector. Bars start at zero and use a separate scale for each dataset. **All metrics** includes the other distance thresholds, average track support and the LiP-Map variants evaluated on Hypersim.

**Visual Localization** reports median translation and rotation errors and pose accuracy at 5 cm / 5° on 7Scenes and Cambridge Landmarks.

## Local preview

Run `python3 -m http.server 8000` from the repository root and open [localhost:8000](http://localhost:8000/). The banner uses a local HLS playlist and requires an HTTP server for playback.
