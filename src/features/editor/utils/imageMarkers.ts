// The attributes the app keeps on a document's images and media. Each is named once, here: the code
// that sets or reads a marker uses its constant, and sanitizeHtml strips the whole list from a
// document's own HTML, so raw HTML can't choose which file shows. A new marker goes in the list too.

/** An img's address as written (documentImages.ts) */
export const MARKDOWN_SRC = 'data-markdown-src';

/** The resolved path an img's file is being read from (previewImages.ts) */
export const IMAGE_PATH = 'data-image-path';

// A media attribute's value as written, once the live one has changed (documentMedia.ts)
export const DOCUMENT_SRC = 'data-document-src';

export const DOCUMENT_SRCSET = 'data-document-srcset';

export const DOCUMENT_POSTER = 'data-document-poster';

/**
 * Set while an element's media addresses are being read (documentMedia.ts), so a failed load of the
 * address as written (against the app's own server) isn't taken for a missing image
 */
export const MEDIA_PENDING = 'data-media-pending';

export const IMAGE_MARKER_ATTRIBUTES = [MARKDOWN_SRC, IMAGE_PATH, DOCUMENT_SRC, DOCUMENT_SRCSET, DOCUMENT_POSTER, MEDIA_PENDING];
