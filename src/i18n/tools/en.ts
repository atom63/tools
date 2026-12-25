import type { ToolTexts } from './types'

/** English text for the tools. Every entry in `zh.ts` needs one here; `npm run verify:i18n` checks. */
export const enTools: ToolTexts = {
  "shared": {
    "inputs": {
      "layout.title": "Title",
      "layout.subtitle": "Subtitle",
      "layout.body": "Body",
      "layout.meta": "Meta",
      "caption": "Caption (empty = auto, - = off)"
    },
    "params": {
      "palette.preset": {
        "label": "Palette"
      },
      "glyph.face": {
        "label": "Face",
        "hint": "Auto follows the palette; or fix it to Sans, Song, Serif Italic or Geist.",
        "options": {
          "auto": "Auto",
          "noto": "Sans",
          "song": "Song",
          "italic": "Serif Italic",
          "atom63": "Geist"
        }
      },
      "post.grain": {
        "label": "Grain",
        "hint": "Adds a layer of print grain. 0 turns it off."
      },
      "post.gradientMap": {
        "label": "Gradient map",
        "hint": "Recolours the picture by its tones in the current palette: the darker of ink and background in the shadows, the lighter in the highlights, accent in between. 0 turns it off."
      },
      "layout.mode": {
        "label": "Type layout",
        "hint": "Avoid keeps the text clear of the picture's ink; overprint lets it sit on the picture, with an outline in the ground colour.",
        "options": {
          "off": "Off",
          "avoid": "Avoid",
          "overprint": "Overprint"
        }
      },
      "layout.solver": {
        "label": "Solver",
        "hint": "Picture over type: a title of up to three characters as wide as the type area, the picture standing in front of it on the bottom margin, every character at least 60% in sight. Cropped bleed: the lockup hangs top left, the picture bleeds off the right and bottom edges with its top on a line of the lockup, a section step from the type. Poster: type behind the object (short titles) or a cropped bleed (portrait and square pages); the picture may be enlarged, cropped or set in front of the title. Picture + lockup fills the type area with the picture and an interlocked lockup, a section step apart on the picture's outline. Type sets no picture: Interlocked splits the title and locks its pieces together, Stepped hangs each row of one size on a character of a row above; the page grids put the ink on the margins and column lines (justified, title column, six columns). Vertical stands the title in columns with the Latin turned a quarter down the far margin. Head and foot keeps the subtitle under the title and stands the smallest text on the bottom margin (Layout moves the foot). Grid aligns to column lines, split uses the space around the picture, free places boxes and snaps their edges.",
        "options": {
          "poster": "Poster",
          "picture": "Picture + lockup",
          "behind": "Picture over type",
          "crop": "Cropped bleed",
          "interlock": "Type · Interlocked",
          "stepped": "Type · Stepped",
          "justified": "Grid · Justified",
          "column": "Grid · Column",
          "columns": "Grid · Columns",
          "vertical": "Vertical · Turned Latin",
          "foot": "Head and foot",
          "grid": "Grid",
          "split": "Split",
          "free": "Free"
        }
      },
      "layout.pick": {
        "label": "Layout",
        "hint": "Poster: which structure; the second half are mirrored. Type: which lockup. Solvers: which layout of the solved set, 1 scoring best."
      },
      "layout.art": {
        "label": "Art",
        "hint": "Centred: the picture stays put and only the type is set. Solved: the picture's place and size are solved with the type, on the same grid.",
        "options": {
          "centre": "Centred",
          "solve": "Solved"
        }
      },
      "layout.ladder": {
        "label": "Type ladder",
        "hint": "The size levels of Grid · Columns, by ink height: the title is 1 and each level below is a share of it. A ladder the text does not fit gives way to a steeper one.",
        "options": {
          "fifth": "Gentle 1 : .67 : .44",
          "golden": "Golden 1 : .38 : .15",
          "two": "Two sizes 1 : .12",
          "dense": "Dense 1 : .26 : .1 : .065"
        }
      },
      "layout.pairing": {
        "label": "Face pairing",
        "hint": "The faces of the vertical poster: the title in Song or Hei, the Latin in serif italic, grotesk capitals or mono capitals.",
        "options": {
          "songItalic": "Song + serif italic",
          "heiGrotesk": "Hei + grotesk caps",
          "heiMono": "Hei + mono caps",
          "songGrotesk": "Song + grotesk caps"
        }
      },
      "layout.face": {
        "label": "Lockup faces",
        "hint": "The faces of the interlocked lockup and of picture + lockup: the title's face and weight, and the Latin beside it. A condensed Song is the Song at 72% of its width. A Traditional character the Simplified face lacks comes from the Traditional one.",
        "options": {
          "auto": "Auto (Song / Hei + serif italic)",
          "songLightItalic": "Light Song + serif italic",
          "songLightGrotesk": "Light Song + light grotesk caps",
          "narrowSong": "Condensed Song + Poppins",
          "narrowSongLight": "Light condensed Song + Poppins Light",
          "heiLightGrotesk": "Light Hei + light grotesk caps",
          "heiPoppins": "Black Hei + Poppins caps",
          "heiMontserrat": "Bold Hei + Montserrat caps",
          "heiOutfit": "Black Hei + Outfit",
          "heiRedHat": "Black Hei + Red Hat Display caps"
        }
      },
      "layout.titleFrame": {
        "label": "Title frame",
        "hint": "Type · Interlocked: the title stands in a frame of its own at the type area's width. The margin is one fixed number, and the frame's top snaps to three places: the margin line, the paper's edge, or one margin off the paper (bleed). Every other line keeps to the margins and the small text stands on the bottom margin; a title of two or three characters is set a character to a row.",
        "options": {
          "off": "Off",
          "margin": "On the margin",
          "edge": "On the paper edge",
          "bleed": "Bleed by one margin"
        }
      },
      "layout.turn": {
        "label": "Turned line",
        "hint": "Type · Interlocked: the date and the small text in Latin or figures become one line, turned a quarter clockwise and hung in the top left or top right corner (outer edge on the side margin, top on the top margin); a flat line of the same size stands in the bottom corner diagonally across to balance it. The lockup does not move. Ignored while the title frame is on.",
        "options": {
          "off": "Off",
          "right": "Right margin",
          "left": "Left margin"
        }
      },
      "layout.turnText": {
        "label": "Turned text",
        "hint": "What the turned line reads: the Latin name in capitals (once more, beside the lockup's), with the date flat in the other bottom corner, or the date and the small text in Latin or figures.",
        "options": {
          "name": "Name",
          "date": "Date"
        }
      },
      "layout.corners": {
        "label": "Four corners",
        "hint": "Picture + lockup: a title of four characters, one in each corner with its outer ink edges on the margin lines; the picture on the axis between the two rows, 48 from the type. The subtitle stands between the top two characters, the small text and the date between the bottom two. Ignored unless the title is four Han characters.",
        "options": {
          "off": "Off",
          "on": "Corners"
        }
      },
      "layout.surround": {
        "label": "Surround",
        "hint": "Picture + lockup: the picture in the middle of the page with a text frame on each side, all against the margin lines. The title at the top left, the Latin name turned a quarter on the right and as long as the picture is tall, the rest of the small text set vertically on the left, the kind and the date as the foot at the bottom right. The picture keeps 48 from the type on every side. Needs a Latin name and two parts of small text. Half surround: the picture in the top right corner of the type area, the title at the bottom left with the Latin name above it, the small text and the short lines of the body at the top left, the kind and the date as the foot at the bottom right. On the edge: the picture is the main visual, on the bottom and right margins, the title with the Latin name under it at the top left, the kind and the date at the top right, the other small text and the short lines of the body at the bottom left. Diagonal: the picture is the main visual at the top left, on the top and left margins; the title is at the bottom right with the Latin name above it; the kind and the date are at the top right, the other small text and the short lines of the body at the bottom left. Curve: four blocks down the page, left and right in turn: the title with the Latin name under it at the top left, the picture as the main visual on the right, the other small text and the short lines of the body on the left, the kind and the date at the bottom right.",
        "options": {
          "off": "Off",
          "on": "Surround",
          "half": "Half",
          "edge": "On the edge",
          "diagonal": "Diagonal",
          "curve": "Curve"
        }
      },
      "layout.marks": {
        "label": "Marks",
        "hint": "A mark in the interlocked lockup is drawn, not set from a font: as tall as the ink of the text beside it, as heavy as that text's strokes, one tight step away.",
        "options": {
          "none": "None",
          "date": "Arrow ↘ before the date",
          "info": "Ring ○ before the small text",
          "small": "Arrow ↘ and ring ○",
          "disc": "Disc ● after the title",
          "ring": "Ring ○ after the title",
          "arrow": "Arrow ↗ after the title"
        }
      },
      "layout.artScale": {
        "label": "Art size",
        "hint": "Centred: the picture's scale. Solved: the share of the type area it aims for (the square of the size)."
      },
      "layout.columns": {
        "label": "Columns"
      },
      "layout.rows": {
        "label": "Rows"
      },
      "layout.margin": {
        "label": "Margin"
      },
      "layout.textSize": {
        "label": "Text size"
      },
      "layout.showGrid": {
        "label": "Show grid"
      }
    },
    "palettes": {
      "paper-moss": "Paper Moss",
      "night-brass": "Night Brass",
      "hud-phosphor": "HUD Phosphor",
      "clay-ink": "Clay Ink",
      "tide-signal": "Tide Signal",
      "atom63-light": "Atom63 Light (Geist)",
      "atom63-dark": "Atom63 Dark (Geist)",
      "atom63-brand": "Atom63 Brand (Geist)",
      "atom63-chart": "Atom63 Chart (Geist)",
      "signal-green": "Signal Green",
      "plain-black": "Plain Black",
      "black-signal": "Black & Signal Green",
      "studio-white": "Studio White",
      "signal-blue": "Signal Blue",
      "ref-black-white": "Black & White",
      "ref-forest-lemon": "Forest & Lemon",
      "ref-lemon-black": "Lemon & Black",
      "ref-pink-black": "Pink & Black",
      "ref-royal-white": "Royal Blue & White",
      "ref-green-black": "Green & Black",
      "ref-violet-white": "Violet & White",
      "ref-black-pink": "Black & Pink",
      "ref-black-yellow-orange": "Black, Yellow & Orange",
      "ref-white-red": "White & Red",
      "ref-cream-blue": "Cream & Blue",
      "ref-white-violet-pink": "White, Violet & Pink",
      "ref-grey-black": "Grey & Black",
      "ref-rose-cream": "Rose & Cream",
      "ref-magenta-black": "Magenta & Black",
      "ref-green-yellow": "Green & Yellow",
      "ref-orange-black": "Orange & Black",
      "ref-grey-red": "Grey & Red",
      "ref-grey-blue": "Grey & Blue",
      "ref-grey-wine-magenta": "Grey, Wine & Magenta"
    },
    "samples": {
      "sample:table-lamp": "Table lamp",
      "sample:chair": "Chair",
      "sample:pendant": "Pendant",
      "sample:side-table": "Side table",
      "sample:lantern": "Lantern",
      "sample:camera": "Camera",
      "sample:headphones": "Headphones",
      "sample:sneaker": "Sneaker",
      "sample:tote-bag": "Tote bag",
      "sample:soda-can": "Soda can",
      "sample:moka-pot": "Moka pot",
      "sample:monstera": "Monstera",
      "sample:helmet": "Helmet",
      "sample:tin-robot": "Tin robot",
      "sample:boombox": "Boombox",
      "sample:power-drill": "Power drill",
      "sample:pineapple": "Pineapple",
      "sample:chips-bag": "Chips bag",
      "sample:donut": "Donut",
      "sample:onigiri": "Onigiri",
      "sample:croissant": "Croissant",
      "sample:broccoli": "Broccoli",
      "sample:red-pepper": "Red pepper",
      "sample:banana": "Banana",
      "sample:watermelon-slice": "Watermelon slice",
      "sample:dancer": "Dancer",
      "sample:swimmer": "Swimmer",
      "sample:stair": "Stair",
      "sample:ridges": "Ridges",
      "sample:pebbles": "Pebbles",
      "sample:cloth": "Red cloth",
      "sample:night-boat": "Night boat",
      "sample:snow-umbrella": "Umbrella in snow",
      "sample:horse": "Black horse",
      "sample:long-coat": "Long coat",
      "sample:phone-off": "Phone off the hook",
      "sample:tulip": "Fading tulip",
      "sample:runner": "Runner",
      "sample:wave": "Wave"
    },
    "stats": {
      "ribs": "Ribs",
      "tiles": "Tiles",
      "changed": "Changed",
      "glyphs": "Glyphs",
      "rings": "Rings",
      "plates": "Plates",
      "ink": "Ink",
      "score": "Score",
      "solver": "Solver",
      "head": "Title shape",
      "grid": "Grid",
      "fill": "Fill",
      "svg": "SVG",
      "subject": "Subject",
      "source": "Source",
      "tolerance": "Tolerance",
      "stretched": "Stretched",
      "moved": "Moved",
      "max shift": "Max shift",
      "levels": "Levels",
      "lines": "Lines",
      "labels": "Labels",
      "signs": "Signs",
      "max stretch": "Max stretch",
      "colours": "Colours",
      "regions": "Regions",
      "rows": "Rows",
      "glyph tiles": "Glyph tiles",
      "cells": "Cells",
      "layout": "Layout",
      "modules": "Modules",
      "callouts": "Callouts",
      "zones": "Zones"
    },
    "statValues": {
      "alpha": "Alpha",
      "backdrop": "Backdrop",
      "full frame": "Full frame"
    }
  },
  "tools": {
    "glyph-fill": {
      "name": "Glyph Fill",
      "description": "Use one character’s outline as a container and fill it with another.",
      "inputs": {
        "container": "Container",
        "fill": "Fill"
      },
      "params": {
        "glyph.detail": {
          "label": "Detail",
          "hint": "Grid subdivision. Higher means smaller, more fill characters and a truer outline."
        },
        "glyph.fillScale": {
          "label": "Scale",
          "hint": "Size of each fill character relative to its cell. Above 1 they overlap."
        },
        "glyph.mode": {
          "label": "Mode",
          "hint": "How character size varies: all the same, by coverage, or only along the edge.",
          "options": {
            "uniform": "Uniform",
            "coverage": "Coverage",
            "edge": "Edge"
          }
        },
        "glyph.threshold": {
          "label": "Threshold",
          "hint": "How much of a cell the container must cover before a character goes in. Higher = thinner, cleaner edges."
        },
        "palette.preset": {
          "hint": "The whole colour set. Atom63 presets also switch to the DS typeface."
        }
      },
      "presets": {
        "forest": "Forest 森 / 木",
        "light": "Light 光 / 日月星",
        "ampersand": "& / AND",
        "rain": "Rain 雨 / 水",
        "layout-forest": "Layout · Forest notes"
      }
    },
    "subject-mask": {
      "name": "Subject Mask",
      "description": "Upload a photo on a white or plain backdrop and cut out the subject. Every other image tool builds on this layer.",
      "inputs": {
        "subject": "Subject"
      },
      "params": {
        "palette.preset": {
          "hint": "Colours of the silhouette and the ground."
        },
        "mask.view": {
          "label": "View",
          "hint": "How to view the cut-out. Check shows a checkerboard that exposes rough edges. Whole photo keeps the background and its own colours.",
          "options": {
            "cutout": "Cutout",
            "silhouette": "Silhouette",
            "outline": "Outline",
            "check": "Check",
            "photo": "Whole photo"
          }
        }
      },
      "presets": {
        "check": "Check · Table lamp",
        "cutout": "Cutout · Chair",
        "silhouette": "Silhouette · Pendant",
        "outline": "Outline · Side table",
        "layout-pendant-overprint": "Layout · Pendant overprint",
        "layout-solve": "Layout · Solved photo",
        "map-chair": "Gradient map · Red chair"
      }
    },
    "image-stretch": {
      "name": "Image Stretch",
      "description": "Cut out the subject, split it into a grid, and stretch some cells along a single seam of pixels.",
      "inputs": {
        "subject": "Subject"
      },
      "params": {
        "palette.preset": {
          "hint": "Ground and label colours."
        },
        "stretch.depth": {
          "label": "Cuts",
          "hint": "How many times the picture is cut recursively. More = fine, dense strips; fewer = a few big blocks."
        },
        "stretch.share": {
          "label": "Share",
          "hint": "Share of cells that get stretched. 0 leaves the original, 1 stretches them all."
        },
        "stretch.reach": {
          "label": "Reach",
          "hint": "How far each cell stretches from its seam, as a share of the cell."
        },
        "stretch.direction": {
          "label": "Direction",
          "hint": "Stretch direction: 0 all vertical, 1 all horizontal, in between a mix."
        },
        "stretch.overlay": {
          "label": "Marks",
          "hint": "Adds corner ticks or index-and-ratio labels to stretched cells, like a technical diagram.",
          "options": {
            "none": "None",
            "marks": "Corner ticks",
            "label": "Ticks + ratio"
          }
        }
      },
      "presets": {
        "chair": "Chair · Horizontal",
        "table-lamp": "Table lamp · Vertical",
        "pendant": "Pendant · Mixed",
        "lantern": "Lantern · Night",
        "layout-chair": "Layout · Chair, vertical title (grid)",
        "map-lamp": "Gradient map · Table lamp"
      }
    },
    "photo-glyph": {
      "name": "Photo Glyph",
      "description": "Cut the subject out of a photo, then fill its silhouette (or the ground around it) with characters or a sentence, optionally in the photo’s own colours.",
      "inputs": {
        "fill": "Fill",
        "subject": "Subject"
      },
      "params": {
        "palette.preset": {
          "hint": "The whole colour set. Atom63 presets also switch to the DS typeface."
        },
        "photo.detail": {
          "label": "Detail",
          "hint": "Grid subdivision. Higher means smaller, more characters and a clearer silhouette."
        },
        "photo.fillScale": {
          "label": "Scale",
          "hint": "Size of each character relative to its cell. Above 1 they overlap."
        },
        "photo.mode": {
          "label": "Mode",
          "hint": "How character size varies. Tone sizes them by the photo’s brightness, so volume shows.",
          "options": {
            "uniform": "Uniform",
            "coverage": "Coverage",
            "edge": "Edge",
            "tone": "Tone"
          }
        },
        "photo.region": {
          "label": "Region",
          "hint": "Fill the subject itself, or the negative space around it.",
          "options": {
            "subject": "Subject",
            "ground": "Ground"
          }
        },
        "photo.colour": {
          "label": "Colour",
          "hint": "Colour characters from the palette, or from the photo at that spot.",
          "options": {
            "palette": "Palette",
            "photo": "Photo"
          }
        }
      },
      "presets": {
        "lamp-tone": "Table lamp · Photo tone",
        "chair-sentence": "Chair · A sentence",
        "pendant-ground": "Pendant · Negative space",
        "lantern-tone": "Lantern · Photo colour",
        "layout-lamp-wrap": "Layout · Table lamp"
      }
    },
    "photo-slice": {
      "name": "Slice Shift",
      "description": "Slice the photo into strips, rings or squares. The subject’s centre stays put, slices slide further the further out they are, and squares swap places in pairs.",
      "inputs": {
        "subject": "Subject"
      },
      "params": {
        "palette.preset": {
          "hint": "Ground and label colours."
        },
        "slice.cut": {
          "label": "Cut",
          "hint": "Cut into horizontal strips, vertical strips, rings around the subject, or a grid of squares that swap places in pairs.",
          "options": {
            "rows": "Rows",
            "cols": "Columns",
            "rings": "Rings",
            "grid": "Grid"
          }
        },
        "slice.count": {
          "label": "Slices",
          "hint": "Number of slices (for the grid, squares per row). The only setting that reshuffles the cut."
        },
        "slice.shift": {
          "label": "Shift",
          "hint": "How far each slice moves; for the grid, how many pairs swap and how far apart. 0 is the original, 1 the largest shift."
        },
        "slice.protect": {
          "label": "Protect",
          "hint": "Share of the subject’s centre that stays still, so it stays recognisable."
        },
        "slice.ground": {
          "label": "Ground",
          "hint": "What sits behind the slices: a plain cut-out, a colour echo, or the whole photo.",
          "options": {
            "cutout": "Cut-out",
            "echo": "Echo",
            "photo": "Full photo"
          }
        }
      },
      "presets": {
        "lamp-rows": "Table lamp · Rows",
        "chair-echo": "Chair · Colour echo",
        "pendant-rings": "Pendant · Rings",
        "lantern-photo": "Lantern · Full photo",
        "lamp-grid": "Table lamp · Grid swap",
        "lantern-grid": "Lantern · Photo grid"
      }
    },
    "contour": {
      "name": "Contour",
      "description": "Pile the subject of a photo (or a few characters) into a mountain and draw it as contour lines with elevations; a character can be carved in as a lake.",
      "inputs": {
        "subject": "Subject",
        "peaks": "Peaks"
      },
      "params": {
        "palette.preset": {
          "hint": "The whole colour set: ground, line and accent."
        },
        "contour.source": {
          "label": "Source",
          "hint": "Where the mountain comes from: the photo’s subject raised up, the peak characters, or the subject with characters carved in. Ripple spreads evenly spaced rings out from the subject’s edge, like water.",
          "options": {
            "subject": "Subject",
            "glyph": "Glyphs",
            "carve": "Carve",
            "ripple": "Ripple"
          }
        },
        "contour.levels": {
          "label": "Levels",
          "hint": "Number of contour lines. Fewer = broad masses, more = dense terrain lines."
        },
        "contour.relief": {
          "label": "Relief",
          "hint": "Strength of the terrain noise. 0 is a smooth hill; higher brings folds and small peaks."
        },
        "contour.spread": {
          "label": "Spread",
          "hint": "How far the foothills spread. Small hugs the outline, large spills into open plains."
        },
        "contour.style": {
          "label": "Style",
          "hint": "How the terrain is drawn: line work, colour bands, or stacked paper layers.",
          "options": {
            "lines": "Lines",
            "bands": "Bands",
            "paper": "Paper layers"
          }
        }
      },
      "presets": {
        "lamp-carve": "Table lamp · Carved",
        "pendant-bands": "Pendant · Bands",
        "side-table-paper": "Side table · Paper layers",
        "glyph-range": "Peaks · Night",
        "pendant-ripple": "Pendant · Ripple",
        "lantern-ripple-paper": "Lantern · Ripple paper",
        "layout-contour-song": "Layout · Contour in Song"
      }
    },
    "sign-wall": {
      "name": "Sign Wall",
      "description": "Build a wall of shop signs from what is in the picture: names stretch to fill each sign, behind the object or tiled into its silhouette.",
      "inputs": {
        "subject": "Subject",
        "words": "Shop words, subject first"
      },
      "params": {
        "palette.preset": {
          "hint": "Overall ground and text colours."
        },
        "sign.layout": {
          "label": "Layout",
          "hint": "How the subject meets the sign wall: split above and below, standing in front, or tiled from signs into its silhouette.",
          "options": {
            "split": "Split",
            "front": "In front",
            "fill": "Silhouette"
          }
        },
        "sign.type": {
          "label": "Type",
          "hint": "Sign typeface. Mixing Sans and Song looks most like a real street.",
          "options": {
            "mix": "Mixed",
            "sans": "Sans",
            "song": "Song"
          }
        },
        "sign.count": {
          "label": "Signs",
          "hint": "Number of signs. More = busier and more crowded."
        },
        "sign.skew": {
          "label": "Skew",
          "hint": "How much sign sizes differ. 0 is an even grid, 1 lets big signs crowd small ones."
        },
        "sign.sub": {
          "label": "Sub line",
          "hint": "The small line on each sign: opening hours, a street number or a masked phone number.",
          "options": {
            "none": "None",
            "hours": "Hours",
            "address": "Address",
            "phone": "Phone (masked)"
          }
        },
        "sign.colour": {
          "label": "Colours",
          "hint": "Where sign colours come from: picked from the photo, street paint colours, or the palette.",
          "options": {
            "photo": "From photo",
            "street": "Street paint",
            "palette": "Palette"
          }
        }
      },
      "presets": {
        "lamp-split": "Table lamp · Split",
        "chair-front": "Chair · In front",
        "lantern-fill": "Lantern · Silhouette",
        "pendant-street": "Pendant · Street paint",
        "layout-sign-street": "Layout · Street sign collage"
      }
    },
    "region-pattern": {
      "name": "Region Pattern",
      "description": "Split the photo into regions by colour and fill each with a black-and-white pattern matched to its tone, the darkest left solid. Patterns can be geometric or made of characters.",
      "inputs": {
        "subject": "Image",
        "glyphs": "Glyph tiles"
      },
      "params": {
        "palette.preset": {
          "hint": "Ground, pattern colour and one accent."
        },
        "region.count": {
          "label": "Regions",
          "hint": "How many colour regions. Fewer = bold print-like blocks, more = a fine collage."
        },
        "region.simplify": {
          "label": "Simplify",
          "hint": "Edge simplification. 0 follows the pixels with jagged edges; higher gives smooth, large shapes."
        },
        "region.scale": {
          "label": "Scale",
          "hint": "Base pattern spacing in pixels. Each region scales it 1 to 3 times by seed."
        },
        "region.library": {
          "label": "Library",
          "hint": "Pattern library: geometric lines, dots and grids, all characters, or geometry with a glyph region or two.",
          "options": {
            "mixed": "Mixed",
            "geometric": "Geometric",
            "glyph": "Glyphs"
          }
        },
        "region.scope": {
          "label": "Scope",
          "hint": "Split the whole photo, or only the subject (from Subject Mask) with the background left plain.",
          "options": {
            "photo": "Whole photo",
            "subject": "Subject only"
          }
        },
        "region.flow": {
          "label": "Flow",
          "hint": "Patterns flow along their own direction. 0 to 1 moves exactly whole tiles, for seamless loops."
        }
      },
      "presets": {
        "lamp-mixed": "Table lamp · Mixed",
        "chair-subject": "Chair · Subject only",
        "lantern-glyphs": "Lantern · Glyphs",
        "side-table-pixel": "Side table · Pixel edges",
        "layout-region-wrap": "Layout · Region pattern"
      }
    },
    "micrographics": {
      "name": "Micrographics",
      "description": "Surround the subject with industrial-label and HUD micro type, barcodes, marks and readouts. Every number on the sheet is measured from the picture.",
      "inputs": {
        "subject": "Subject image"
      },
      "params": {
        "palette.preset": {
          "hint": "Ground, the ink of the micrographics, and one accent."
        },
        "micro.flavor": {
          "label": "Flavor",
          "hint": "Label: a printed product label on a light ground. HUD: readouts and crosshairs on a dark screen.",
          "options": {
            "label": "Industrial label",
            "hud": "HUD readout"
          }
        },
        "micro.layout": {
          "label": "Layout",
          "hint": "Where the micrographics go: clusters in the corners, a strip along the bottom, both, or gathered into widget cards on their own (density sets 1, 2 or 3, each card built differently).",
          "options": {
            "corners": "Corners",
            "strip": "Strip",
            "both": "Corners + strip",
            "widget": "Widget"
          }
        },
        "micro.density": {
          "label": "Density",
          "hint": "How many modules per cluster and how many corners get one; callouts rise with it from 1 to 4."
        },
        "micro.image": {
          "label": "Image",
          "hint": "How the subject is drawn: the photo, or a 1-bit dither, flat pixels or halftone dots, as if printed on a label or shown on a screen.",
          "options": {
            "photo": "Photo",
            "dither": "Dither",
            "pixel": "Pixel",
            "halftone": "Halftone"
          }
        },
        "micro.script": {
          "label": "Script",
          "hint": "Label text in English, Chinese, or mixed Chinese, English and Japanese.",
          "options": {
            "en": "English",
            "zh": "Chinese",
            "mix": "Mixed"
          }
        },
        "micro.boot": {
          "label": "Boot",
          "hint": "Boot animation progress: text types out, leaders grow, modules appear in turn. 1 = everything shown."
        }
      },
      "presets": {
        "lamp-label": "Table lamp · Product label",
        "chair-strip": "Chair · Spec strip",
        "lantern-hud": "Lantern · HUD",
        "pendant-hud-zh": "Pendant · Chinese HUD",
        "lamp-widget": "Table lamp · Widget card",
        "donut-dither": "Donut · Dithered label",
        "camera-pixel-hud": "Camera · Pixel HUD",
        "lantern-widgets-hud": "Lantern · HUD widget wall"
      }
    },
    "tape": {
      "name": "Tape",
      "description": "A torn piece of tape, or a paper clip, to hold things on the page.",
      "inputs": {},
      "params": {
        "palette.preset": {
          "hint": "Only the ground follows; tape has its own colour."
        },
        "tape.kind": {
          "label": "Kind",
          "options": {
            "masking": "Masking",
            "kraft": "Kraft",
            "duct": "Duct",
            "clear": "Clear",
            "matte": "Matte",
            "black": "Black",
            "white": "White",
            "clip": "Paper clip"
          }
        },
        "tape.length": {
          "label": "Length",
          "hint": "In widths of the tape. On a page its frame decides."
        }
      },
      "presets": {
        "masking": "Masking",
        "kraft": "Kraft",
        "duct": "Duct",
        "clear": "Clear",
        "matte": "Matte",
        "black": "Black",
        "white": "White",
        "clip": "Paper clip"
      }
    },
    "sticker": {
      "name": "Sticker",
      "description": "A round one, a burst, a label, or a photo’s subject cut out with a white edge. A corner can come away.",
      "inputs": {
        "words": "Words",
        "note": "Small line",
        "subject": "Photo"
      },
      "params": {
        "palette.preset": {
          "hint": "The sticker’s colours and the ground."
        },
        "sticker.shape": {
          "label": "Shape",
          "hint": "A cut-out shows the photo’s subject, the others show words.",
          "options": {
            "circle": "Circle",
            "burst": "Burst",
            "label": "Label",
            "cutout": "Cut-out"
          }
        },
        "sticker.color": {
          "label": "Colour",
          "options": {
            "accent": "Accent",
            "ink": "Ink",
            "secondary": "Secondary",
            "white": "White",
            "holo": "Holographic"
          }
        },
        "sticker.peel": {
          "label": "Peel",
          "hint": "How far one corner has come away."
        },
        "sticker.corner": {
          "label": "Corner",
          "options": {
            "bottom-right": "Bottom right",
            "bottom-left": "Bottom left",
            "top-left": "Top left",
            "top-right": "Top right"
          }
        },
        "sticker.gloss": {
          "label": "Gloss"
        }
      },
      "presets": {
        "free": "Round · Free entry",
        "burst": "Burst · Not for sale",
        "fragile": "Label · Fragile",
        "holo": "Holographic · 9",
        "camera": "Cut-out · Camera"
      }
    },
    "type-cone": {
      "name": "Type Cone",
      "description": "A word a tier, turning round a cone, each tier the other way from the one above. After half a turn the picture is the same again, so it loops without a seam.",
      "inputs": {
        "words": "Words, one a tier, up to eight",
        "top": "On top (* is a star)"
      },
      "params": {
        "palette.preset": {
          "hint": "The type, the cone and the ground."
        },
        "cone.turn": {
          "label": "Turn",
          "hint": "How many half turns it has made. At a whole number the picture is the one at 0, so it loops without a seam."
        },
        "cone.taper": {
          "label": "Taper",
          "hint": "1 is a cone, 0 a straight tin."
        },
        "cone.tilt": {
          "label": "Tilt",
          "hint": "From how high up it is seen: more bends the lines more."
        },
        "cone.band": {
          "label": "Band height"
        },
        "cone.lines": {
          "label": "Lines",
          "hint": "How many a tier; 0 is none."
        },
        "cone.face": {
          "label": "Face",
          "options": {
            "heavy": "Heavy",
            "narrow": "Narrow",
            "wide": "Wide",
            "black": "Black",
            "hanWide": "Wide Han"
          }
        }
      },
      "presets": {
        "tree": "ROCK AROUND THE TREE",
        "hill": "Up, tier by tier",
        "tin": "Tin",
        "cone": "Cornet"
      }
    },
    "data-chart": {
      "name": "Data Chart",
      "description": "A few typed rows as a table, a timeline, bars, lanes or a grid. Lengths are drawn to scale.",
      "inputs": {
        "rows": "Rows (two spaces: next column, * marks, # heads)"
      },
      "params": {
        "palette.preset": {
          "hint": "The colour of the type, the bars and the ground."
        },
        "chart.kind": {
          "label": "Structure",
          "hint": "The same rows, set another way. A timeline reads the times in the first column, bars the first number after the name.",
          "options": {
            "table": "Table",
            "timeline": "Timeline",
            "bars": "Bars",
            "lanes": "Lanes",
            "grid": "Grid"
          }
        },
        "chart.run": {
          "label": "Direction",
          "hint": "A table always has a row to a line; Parted sets its words at the two sides and leaves the middle to a picture; in one half, the lines run on through the other.",
          "options": {
            "across": "Across",
            "down": "Down",
            "parted": "Parted",
            "start": "Left half",
            "end": "Right half"
          }
        },
        "chart.fill": {
          "label": "Fill",
          "hint": "One ink draws it in the ink alone, Reversed in the colour of the paper: for a panel or a photo.",
          "options": {
            "open": "Lines",
            "solid": "Solid",
            "mono": "One ink",
            "reversed": "Reversed"
          }
        },
        "chart.line": {
          "label": "Line",
          "hint": "The lines between two rows or two cells."
        },
        "chart.face": {
          "label": "Typeface",
          "options": {
            "sans": "Sans",
            "narrow": "Narrow",
            "wide": "Wide",
            "mono": "Mono",
            "serif": "Serif"
          }
        },
        "chart.grow": {
          "label": "Drawn",
          "hint": "From 0 to 1 it is drawn row by row; key it on the timeline."
        }
      },
      "presets": {
        "table": "Table · Last ferry",
        "timeline": "Timeline · One evening",
        "bars": "Bars · Coffee",
        "lanes": "Lanes · Night swim",
        "grid": "Grid · Bread",
        "day": "Timeline down · One evening"
      }
    },
    "merged-outline": {
      "name": "Merged Outline",
      "description": "Letters and small shapes with even bands of colour round them. Where they stand close the bands run into one, so the outermost takes the form of the word.",
      "inputs": {
        "word": "Word (a space starts a row)"
      },
      "params": {
        "merge.bands": {
          "label": "Bands",
          "hint": "Bands of colour round the letters. After every second one there is a gap in the ground's colour."
        },
        "merge.width": {
          "label": "Band width"
        },
        "merge.loose": {
          "label": "Looseness",
          "hint": "At 0 the letters stand straight; higher, each turns and changes size more."
        },
        "merge.shapes": {
          "label": "Small shapes",
          "options": {
            "mixed": "Mixed",
            "none": "None",
            "dots": "Dots",
            "sparks": "Sparks",
            "flowers": "Flowers",
            "drops": "Drops"
          }
        },
        "merge.push": {
          "label": "Push",
          "hint": "The bands move outward from the letters. At a whole number the picture is the same as at 0, so it loops without a seam."
        },
        "merge.face": {
          "label": "Face",
          "options": {
            "heavy": "Heavy",
            "narrow": "Narrow",
            "wide": "Wide",
            "black": "Black",
            "hanWide": "Wide Chinese"
          }
        }
      },
      "presets": {
        "play": "一起玩 · Shapes",
        "hum": "HUM · Rings",
        "rain": "下雨天 · Drops",
        "fruit": "RIPE · Sticker"
      }
    },
    "type-void": {
      "name": "Type Void",
      "description": "A few large letters round an empty shape, each reaching from the shape to the edge of the page. Where the shape comes near an edge the letters there are short, and on the other side long. Three to six letters a half read best.",
      "inputs": {
        "word": "Words, half above and half below"
      },
      "params": {
        "void.shape": {
          "label": "Empty shape",
          "options": {
            "circle": "Circle",
            "square": "Square",
            "flower": "Flower",
            "star": "Star",
            "diamond": "Diamond"
          }
        },
        "void.size": {
          "label": "Size"
        },
        "void.away": {
          "label": "Off centre",
          "hint": "How far the empty shape is from the middle. 0 is the middle."
        },
        "void.orbit": {
          "label": "Orbit",
          "hint": "Which way the empty shape is off the centre; once round is 1, and the letters follow. At a whole number the picture is the same as at 0, so it loops without a seam. With no distance off centre nothing moves."
        },
        "void.look": {
          "label": "Look",
          "options": {
            "letters": "Letters only",
            "cells": "A colour for each"
          }
        },
        "void.face": {
          "label": "Face",
          "options": {
            "heavy": "Heavy",
            "narrow": "Narrow",
            "wide": "Wide",
            "black": "Black",
            "hanWide": "Wide Chinese"
          }
        }
      },
      "presets": {
        "open": "OPEN SPACE · Circle",
        "moon": "MOON · Letters only",
        "table": "ROUND TABLE · Flower",
        "door": "下雨了 别出门 · Square"
      }
    },
    "pattern-ground": {
      "name": "Pattern Ground",
      "description": "Five patterns that fill the page: stripes, braids, rings, geometric parts and strata. A word can hide in them: inside its letters the stripes turn, the colours change or the layers slip.",
      "inputs": {
        "word": "Word, if any (a space starts a row)"
      },
      "params": {
        "palette.preset": {
          "hint": "A pattern takes four colours. With a word in a braid, rings or parts, the ground keeps to two and the word has the others."
        },
        "pattern.kind": {
          "label": "Pattern",
          "options": {
            "stripes": "Stripes",
            "braid": "Braid",
            "rings": "Rings",
            "parts": "Parts",
            "strata": "Strata"
          }
        },
        "pattern.count": {
          "label": "Count",
          "hint": "Cells across the page; for braids and strata, how many down it."
        },
        "pattern.fine": {
          "label": "Fineness",
          "hint": "Lines or rings in each cell, or strands in a braid."
        },
        "pattern.weight": {
          "label": "Weight"
        },
        "pattern.change": {
          "label": "Variation",
          "hint": "At 0 every cell is alike; higher, they differ in direction, size or colour. Braids get tighter. In stripes with a word only the letters change."
        },
        "pattern.shift": {
          "label": "Shift",
          "hint": "At a whole number the picture is the same as at 0, so it loops without a seam."
        }
      },
      "presets": {
        "turn": "转 · Stripes",
        "patchwork": "Striped patchwork",
        "braid": "Braid",
        "targets": "OK · Rings",
        "parts": "Geometric parts",
        "strata": "山 · Strata"
      }
    },
    "type-flake": {
      "name": "Type Flake",
      "description": "One word on every arm of a snowflake that turns on an arm at a time and changes its faces half way, with evenly spaced lines running out from it.",
      "inputs": {
        "word": "On each arm, from the middle out"
      },
      "params": {
        "palette.preset": {
          "hint": "The type, the lines and the ground."
        },
        "flake.turn": {
          "label": "Turn",
          "hint": "How many arms it has turned on. After every 3 the picture is the first one again, so 0 to 3 loops without a seam."
        },
        "flake.arms": {
          "label": "Arms"
        },
        "flake.lines": {
          "label": "Lines",
          "hint": "0 is none."
        },
        "flake.gap": {
          "label": "Line gap"
        },
        "flake.twigs": {
          "label": "Twigs",
          "hint": "How far the twigs reach; 0 is none."
        },
        "flake.face": {
          "label": "Face",
          "hint": "With one face there is no change on the way.",
          "options": {
            "mixed": "Mixed",
            "heavy": "Heavy",
            "narrow": "Narrow",
            "wide": "Wide",
            "black": "Black",
            "hanWide": "Wide Han"
          }
        }
      },
      "presets": {
        "snow": "SNOW",
        "han": "大雪 Heavy snow",
        "bloom": "BLOOM",
        "spin": "GO"
      }
    },
    "type-rings": {
      "name": "Type Rings",
      "description": "Rings of type pushed out from behind a ball. After a whole ring the picture is the same again, so it loops without a seam.",
      "inputs": {
        "ring": "Round the ball",
        "ball": "On the ball"
      },
      "params": {
        "palette.preset": {
          "hint": "The type, the ball and the ground."
        },
        "rings.push": {
          "label": "Push",
          "hint": "How many rings it has gone out. At a whole number the picture is the one at 0, so it loops without a seam."
        },
        "rings.letters": {
          "label": "Letters a ring",
          "hint": "A whole number of times the words. More letters make closer rings."
        },
        "rings.ball": {
          "label": "Ball",
          "hint": "At 0 there is no ball, and the letters grow from the middle."
        },
        "rings.bounce": {
          "label": "Bounce",
          "hint": "The ball jumps each time a ring goes out."
        },
        "rings.shade": {
          "label": "Dot shade"
        },
        "rings.face": {
          "label": "Face",
          "options": {
            "heavy": "Heavy",
            "narrow": "Narrow",
            "wide": "Wide",
            "black": "Black",
            "hanWide": "Wide Han"
          }
        }
      },
      "presets": {
        "ho": "HO HO HO",
        "echo": "回声 Echo",
        "tunnel": "OUT tunnel",
        "orbit": "Once more around"
      }
    },
    "object": {
      "name": "Object",
      "description": "Clips, a pin, torn paper, a tag, a stamp and a receipt: photos already cut out, to lay on the page.",
      "inputs": {},
      "params": {
        "palette.preset": {
          "hint": "Only the ground follows; an object has its own colours."
        },
        "object.kind": {
          "label": "Kind",
          "options": {
            "paper-clip": "Paper clip",
            "binder-clip": "Binder clip",
            "push-pin": "Push pin",
            "torn-paper": "Torn paper",
            "torn-kraft": "Torn kraft",
            "hang-tag": "Hang tag",
            "stamp": "Blank stamp",
            "receipt": "Blank receipt"
          }
        },
        "object.shadow": {
          "label": "Shadow"
        }
      },
      "presets": {
        "paper-clip": "Paper clip",
        "binder-clip": "Binder clip",
        "push-pin": "Push pin",
        "torn-paper": "Torn paper",
        "torn-kraft": "Torn kraft",
        "hang-tag": "Hang tag",
        "stamp": "Blank stamp",
        "receipt": "Blank receipt"
      }
    },
    "ribbed-glass": {
      "name": "Ribbed Glass",
      "description": "A pane of patterned glass over the page. Its ribs break up the photo and the type under it.",
      "inputs": {},
      "params": {
        "palette.preset": {
          "hint": "Only the ground follows; the glass has no colour of its own."
        },
        "glass.kind": {
          "label": "Pattern",
          "options": {
            "reeds": "Reeds",
            "steps": "Steps",
            "waves": "Waves",
            "blocks": "Blocks"
          }
        },
        "glass.rib": {
          "label": "Rib width",
          "hint": "How wide one rib is, in page pixels."
        },
        "glass.bend": {
          "label": "Refraction",
          "hint": "Further right, the page under it is thrown further."
        },
        "glass.frost": {
          "label": "Frost",
          "hint": "How blurred it is behind the glass."
        },
        "glass.fade": {
          "label": "Fade in",
          "hint": "How long the way is from plain glass to full ribs, from the left (from the top for steps). 0 is a hard edge."
        },
        "glass.tall": {
          "label": "Proportion",
          "hint": "How many times as high as it is wide. On a page its frame decides."
        }
      },
      "presets": {
        "reeds": "Reeds",
        "fine": "Fine reeds",
        "fade": "Reeds fading in",
        "steps": "Steps",
        "waves": "Waves",
        "blocks": "Blocks"
      }
    },
    "photo-tiles": {
      "name": "Photo Tiles",
      "description": "A photo cut into a grid and printed in one or two inks. Some tiles stay in place, others turn into a detail, a negative or a flat colour.",
      "inputs": {
        "subject": "Photo"
      },
      "params": {
        "palette.preset": {
          "hint": "The ink, the second colour and the ground."
        },
        "tiles.columns": {
          "label": "Columns",
          "hint": "How many tiles across. The rows follow."
        },
        "tiles.change": {
          "label": "Changed",
          "hint": "How many tiles turn into a detail, a negative or a flat colour. 0 is the whole photo."
        },
        "tiles.gap": {
          "label": "Gap",
          "hint": "How much ground shows between tiles."
        },
        "tiles.method": {
          "label": "Method",
          "options": {
            "grit": "Offset grit",
            "copier": "Photocopy",
            "newsprint": "Coarse dots",
            "stipple": "Stipple",
            "laid": "Engraved lines"
          }
        },
        "tiles.tone": {
          "label": "Ink",
          "hint": "Further right there is more ink, further left more paper."
        },
        "tiles.cut": {
          "label": "Cut",
          "hint": "Even cells, uneven ones, or the whole photo again in every cell.",
          "options": {
            "even": "Even",
            "uneven": "Uneven",
            "repeat": "Repeated"
          }
        }
      },
      "presets": {
        "runner": "Runner · five across",
        "swimmer": "Swimmer · blue",
        "dancer": "Dancer · two across",
        "wave": "Wave · fine grid",
        "crowd": "Repeated · runner",
        "uneven": "Uneven · staircase"
      }
    },
    "construction": {
      "name": "Construction Lines",
      "description": "Draws the layout's own structure: edges, nodes, dimensions or rays, all worked out from the elements on the page. When an element moves, the lines follow.",
      "inputs": {},
      "params": {
        "palette.preset": {
          "hint": "The lines take their colour from the palette."
        },
        "lines.style": {
          "label": "Style",
          "options": {
            "edges": "Edges",
            "nodes": "Nodes",
            "measure": "Dimensions",
            "rays": "Rays"
          }
        },
        "lines.count": {
          "label": "Elements",
          "hint": "How many elements get lines, from the largest down."
        },
        "lines.reach": {
          "label": "Reach",
          "hint": "How far the lines run past the elements. 1 is to the edge of the page."
        },
        "lines.weight": {
          "label": "Line width"
        },
        "lines.color": {
          "label": "Colour",
          "options": {
            "accent": "Accent",
            "ink": "Ink",
            "secondary": "Secondary"
          }
        },
        "lines.numbers": {
          "label": "Numbers",
          "hint": "The real places, sizes or angles, in page pixels and degrees."
        }
      },
      "presets": {
        "edges": "Edges",
        "nodes": "Nodes",
        "measure": "Dimensions",
        "rays": "Rays"
      }
    },
    "drawing": {
      "name": "Drawing",
      "description": "Small pictures in torn paper, oil pastel, ink, felt pen and poster paint, already cut out, to lay on the page.",
      "inputs": {},
      "params": {
        "palette.preset": {
          "hint": "Only the ground follows; a drawing has its own colours."
        },
        "drawing.kind": {
          "label": "Picture",
          "options": {
            "diver": "Diver",
            "cyclist": "Cyclist",
            "trumpeter": "Trumpeter",
            "hug": "Two people hugging",
            "tightrope": "Tightrope walker",
            "umbrella": "Person with an umbrella",
            "whale": "Whale",
            "crow": "Crow",
            "crab": "Crab",
            "fishbone": "Fish with its bones",
            "record-player": "Record player",
            "bottle": "Bottle and glass",
            "alarm-clock": "Alarm clock",
            "shout": "Shouting",
            "lion": "Lion",
            "crocodile": "Crocodile",
            "spider": "Spider",
            "snail": "Snail",
            "dinosaur": "Dinosaur",
            "telephone": "Telephone",
            "mug": "Mug",
            "cake": "Cake",
            "faller": "Falling",
            "dancers": "Dancing couple",
            "sofa": "Carrying a sofa",
            "radish-hug": "Hugging a radish",
            "tuba": "Tuba player",
            "fig": "Fig",
            "poppy": "Poppy",
            "tick": "Tick",
            "cross": "Cross",
            "loop-arrow": "Looping arrow",
            "speech-bubble": "Speech bubble",
            "frame": "Frame",
            "asterisk": "Asterisk",
            "ring": "Ring"
          }
        }
      },
      "presets": {
        "diver": "Diver",
        "cyclist": "Cyclist",
        "trumpeter": "Trumpeter",
        "hug": "Two people hugging",
        "tightrope": "Tightrope walker",
        "umbrella": "Person with an umbrella",
        "whale": "Whale",
        "crow": "Crow",
        "crab": "Crab",
        "fishbone": "Fish with its bones",
        "record-player": "Record player",
        "bottle": "Bottle and glass",
        "alarm-clock": "Alarm clock",
        "shout": "Shouting",
        "lion": "Lion",
        "crocodile": "Crocodile",
        "spider": "Spider",
        "snail": "Snail",
        "dinosaur": "Dinosaur",
        "telephone": "Telephone",
        "mug": "Mug",
        "cake": "Cake",
        "faller": "Falling",
        "dancers": "Dancing couple",
        "sofa": "Carrying a sofa",
        "radish-hug": "Hugging a radish",
        "tuba": "Tuba player",
        "fig": "Fig",
        "poppy": "Poppy",
        "tick": "Tick",
        "cross": "Cross",
        "loop-arrow": "Looping arrow",
        "speech-bubble": "Speech bubble",
        "frame": "Frame",
        "asterisk": "Asterisk",
        "ring": "Ring"
      }
    },
    "cut-card": {
      "name": "Cut Card",
      "description": "A translucent card cut by hand into a shape. Large type under it shows through as one pale colour.",
      "inputs": {},
      "params": {
        "palette.preset": {
          "hint": "Only the ground follows; the card has its own colour."
        },
        "card.shape": {
          "label": "Shape",
          "hint": "With Free cut, every seed is another shape.",
          "options": {
            "free": "Free cut",
            "stairs": "Stairs",
            "step": "Step",
            "flag": "Flag",
            "comb": "Comb",
            "bite": "Bite"
          }
        },
        "card.tall": {
          "label": "Proportion",
          "hint": "How many times as high as it is wide. On a page its frame decides."
        },
        "card.crooked": {
          "label": "Crooked",
          "hint": "At 0 it was cut along a ruler."
        },
        "card.stock": {
          "label": "Stock",
          "options": {
            "corrugated": "Corrugated",
            "board": "Recycled board",
            "smooth": "Smooth card"
          }
        },
        "card.color": {
          "label": "Colour",
          "options": {
            "brown": "Brown",
            "grey": "Grey",
            "white": "White",
            "black": "Black",
            "red": "Red",
            "yellow": "Yellow",
            "green": "Green",
            "blue": "Blue"
          }
        },
        "card.clear": {
          "label": "Show-through",
          "hint": "How clearly the page under the card shows: pale on a dark card, dark on a light one."
        }
      },
      "presets": {
        "free": "Free cut",
        "stairs": "Stairs",
        "step": "Step",
        "flag": "Flag",
        "comb": "Comb",
        "bite": "Bite"
      }
    },
    "overlay-sheet": {
      "name": "Overlay Sheet",
      "description": "A smaller translucent sheet over the page, with the same content in another layout.",
      "inputs": {
        "title": "Title",
        "latin": "Subtitle",
        "list": "Rows",
        "note": "Small print",
        "mark": "Large mark"
      },
      "params": {
        "palette.preset": {
          "hint": "The colour of the type and the ground."
        },
        "sheet.follow": {
          "label": "Follow the page",
          "hint": "What is left empty takes the page’s own words, and changes with them."
        },
        "sheet.thick": {
          "label": "Thickness",
          "hint": "A thicker sheet has a heavier edge and shadow, and softens the page more.",
          "options": {
            "thin": "Thin",
            "medium": "Medium",
            "thick": "Thick"
          }
        },
        "sheet.cover": {
          "label": "Cover",
          "hint": "More paper to the right, clearer to the left."
        },
        "sheet.soft": {
          "label": "Softness",
          "hint": "How soft the page looks through the sheet."
        },
        "sheet.stock": {
          "label": "Stock",
          "options": {
            "white": "White",
            "warm": "Warm",
            "cool": "Cool"
          }
        },
        "sheet.type": {
          "label": "Type",
          "options": {
            "ink": "Dark",
            "accent": "Accent"
          }
        }
      },
      "presets": {
        "follow": "Follow the page",
        "timetable": "Timetable · Fifty Metres",
        "inventory": "Inventory · Found"
      }
    },
    "photo-print": {
      "name": "Photo Print",
      "description": "Prints a photo in ink: dots, flat colours, a wash or a photocopy. By default the page’s paper decides.",
      "inputs": {
        "subject": "Photo"
      },
      "params": {
        "palette.preset": {
          "hint": "The ink, the second ink and the ground."
        },
        "print.method": {
          "label": "Method",
          "hint": "By the paper: a photo is printed the way the page’s paper is.",
          "options": {
            "paper": "By the paper",
            "duotone": "Duotone",
            "stipple": "Stipple",
            "grit": "Offset grit",
            "spiral": "One line",
            "riso": "Riso",
            "xuan": "Ink wash",
            "map": "Flat colours",
            "newsprint": "Coarse dots",
            "copier": "Photocopy",
            "cotton": "Letterpress",
            "paste": "Paste-up",
            "screen": "Screen print",
            "board": "Board print",
            "black": "Light ink",
            "laid": "Engraved lines",
            "corrugated": "Box print",
            "thermal": "Thermal",
            "carbon": "Carbon copy",
            "blueprint": "Blueprint",
            "form": "Dot matrix",
            "gold": "Gold wash",
            "pearl": "Fine dots"
          }
        },
        "print.area": {
          "label": "Area",
          "hint": "The whole photo, or its subject alone. Auto: only letterpress, screen print, black card and blueprint take the subject alone.",
          "options": {
            "auto": "Auto",
            "whole": "Whole",
            "subject": "Subject"
          }
        },
        "print.tone": {
          "label": "Ink",
          "hint": "More ink to the right, more bare paper to the left."
        },
        "print.cell": {
          "label": "Dot size",
          "hint": "The size of the dots, the grain and the slips between plates; for the methods drawn in lines, how far apart the lines are."
        },
        "print.move": {
          "label": "Movement",
          "hint": "The photo is dragged this way, as if the camera moved.",
          "options": {
            "still": "Still",
            "across": "Across",
            "down": "Down",
            "rising": "Rising",
            "falling": "Falling"
          }
        },
        "print.second": {
          "label": "Second ink",
          "hint": "Riso and letterpress: what is close to the accent in the photo takes a second ink. Duotone: it colours the middle tones."
        }
      },
      "presets": {
        "swimmer": "Riso · Swimmer",
        "stair": "Photocopy · Stair",
        "dancer": "Screen print · Dancer",
        "ridges": "Flat colours · Ridges",
        "pebbles": "Coarse dots · Pebbles",
        "cloth": "Ink wash · Red cloth",
        "night-boat": "Paste-up · Night boat",
        "umbrella": "Letterpress · Umbrella in snow",
        "moving": "Duotone · Movement",
        "grains": "Stipple · Dancer",
        "grit": "Offset grit · runner",
        "one-line": "One line · Red cloth"
      }
    },
    "lettering": {
      "name": "Lettering",
      "description": "Type a few characters and they are built stroke by stroke into a title. Every character of a row stands in the same square, and the slits between strokes and the gaps between characters share one unit. In the first five styles the strokes grow until one thin slit is left between them.",
      "inputs": {
        "words": "Words, a space for a new row",
        "latin": "Latin line under them",
        "tag": "Small tag after the Latin line"
      },
      "params": {
        "palette.preset": {
          "hint": "The word takes the ink; the Latin line takes the accent where it stands out enough."
        },
        "lettering.style": {
          "label": "Style",
          "hint": "Seven ways to draw the same skeleton.",
          "options": {
            "full": "Full black",
            "rake": "Raked",
            "boot": "Stepped feet",
            "octa": "Octagon",
            "dash": "Heavy italic",
            "block": "Block",
            "soft": "Soft corners"
          }
        },
        "lettering.weight": {
          "label": "Weight",
          "hint": "A word with many strokes turns lighter by itself when they do not fit. Characters set in a typeface keep their weight."
        },
        "lettering.lean": {
          "label": "Lean"
        },
        "lettering.step": {
          "label": "Step",
          "hint": "How much lower each character sits than the one before."
        },
        "lettering.surprise": {
          "label": "One surprise",
          "options": {
            "none": "None",
            "shutter": "Shutter",
            "slice": "Slice",
            "waterline": "Waterline",
            "inline": "Inline"
          }
        },
        "lettering.amount": {
          "label": "How much of it"
        }
      },
      "presets": {
        "stall": "夜班面馆 · Night shift noodles",
        "rush": "大步向前 · Stride ahead",
        "continued": "未完待续 · To be continued",
        "signal": "满格信号 · Full signal",
        "lucky": "好运连连 · Luck keeps coming",
        "fall": "自由落体 · Free fall",
        "tomorrow": "明天见 · See you tomorrow",
        "sunrise": "日出 · Sunrise"
      }
    },
  }
}
