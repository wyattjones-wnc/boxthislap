# Photomode conversion fixtures

`embedded-srgb.jpg`, `.png`, and `.webp` are generated 48×32 solid RGB (56, 112, 96) images with a real embedded sRGB ICC profile from Pillow ImageCms. They verify browser decoding, conversion, profile-free output, and pixel colors without using user photographs.

`animated.png` and `animated.webp` are generated 16×16, two-frame green/red animations. They verify that accepting color profiles does not silently flatten animated inputs.
