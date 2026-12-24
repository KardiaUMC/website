// Runs inside the preview frame after the site's own script: tells the editor the page is ready.
if (window.frameElement) window.frameElement.dispatchEvent(new Event('ed-ready'));
