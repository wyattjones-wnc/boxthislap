# Photomode conversion fixtures

`embedded-srgb.jpg`, `.png`, and `.webp` are generated 48×32 solid RGB (56, 112, 96) images with a real embedded sRGB ICC profile from Pillow ImageCms. They verify browser decoding, conversion, profile-free output, and pixel colors without using user photographs.

`animated.png` and `animated.webp` are generated 16×16, two-frame green/red animations. They verify that accepting color profiles does not silently flatten animated inputs.

The `capture-*` fixtures are generated solid-color images for metadata-date parsing: EXIF originals with a different digitization/modification date and offset, PNG creation text/XMP, invalid dates, and modification-only metadata. Capture dates must survive conversion as separate metadata without uploading the source EXIF/XMP.

`capture-compressed.png` preserves the embedded-sRGB fixture pixels and adds a valid zTXt Creation Time chunk with an RFC timestamp, to verify native browser metadata decompression.
