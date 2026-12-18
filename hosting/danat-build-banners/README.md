# Legacy Danat Build banner upload endpoint

**This PHP uploader is no longer used by the Danat Build app.** The current Direct Advertisers screen uploads banner images to the shared Cloudflare Worker `danat-media-worker` and the `danat-advertising` R2 bucket, under the isolated `danat-build/` prefix.

Do not install or use `upload.php` for new Danat Build releases. The source file is retained here as historical reference only. If an older copy was previously uploaded to the website, this repository change does not remove that live PHP file from the hosting account; it can be removed separately after confirming no other service calls it.
