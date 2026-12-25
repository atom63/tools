import type { ToolTexts } from './types'

/** Chinese text for the tools: names, descriptions, inputs, parameters, presets, palettes. How the UI uses them: `src/i18n/localizeTool.ts`. */
export const zhTools: ToolTexts = {
  "shared": {
    "inputs": {
      "layout.title": "标题",
      "layout.subtitle": "副标题",
      "layout.body": "正文",
      "layout.meta": "信息",
      "caption": "标注（空 = 自动，- = 关）"
    },
    "params": {
      "palette.preset": {
        "label": "配色"
      },
      "glyph.face": {
        "label": "字体",
        "hint": "auto 跟配色走；也可固定黑体、宋体、衬线斜体或 Geist。",
        "options": {
          "auto": "跟配色",
          "noto": "黑体",
          "song": "宋体",
          "italic": "衬线斜体",
          "atom63": "Geist"
        }
      },
      "post.grain": {
        "label": "颗粒",
        "hint": "叠一层印刷颗粒，0 为关闭。"
      },
      "post.gradientMap": {
        "label": "渐变映射",
        "hint": "按明暗把画面换成当前配色：墨色和底色里深的给暗部、浅的给亮部，中间强调色。0 为关闭。"
      },
      "layout.mode": {
        "label": "版式",
        "hint": "避让：文字绕开图像的墨迹；叠印：文字可以压在图上，带底色描边。",
        "options": {
          "off": "关",
          "avoid": "避让",
          "overprint": "叠印"
        }
      },
      "layout.solver": {
        "label": "解法",
        "hint": "图压字：三个字以内的标题放大到版心宽，图站在下页边、压在字前，每个字至少露出六成；裁图出血：字组挂在版心左上角，图放大出血到右边和下边，图顶对齐字组的一条线，到字隔一个大间距；海报结构：字在图后（短标题）和裁图出血（竖版、方版）两种，图可以放大裁切、压在字前；图 + 字组是图和咬合字组一起顶满版心，图的轮廓到字隔一个大间距；纯文字不放图，咬合是把标题拆开再咬在一起的字组，阶梯是同一字号逐行挂在上一行的字上；页面网格让墨迹贴页边和栏线（满版两端齐、竖排标题栏、6 栏）；竖排是竖排标题加转了 90° 的英文；标题 + 压脚是标题带副标题在上，最小的字压在下页边（排法换压脚的位置）；网格对齐栏线，分割用图像四周的留白，自由摆放后吸附对齐。",
        "options": {
          "poster": "海报结构",
          "picture": "图 + 字组",
          "behind": "图压字",
          "crop": "裁图出血",
          "interlock": "纯文字 · 咬合",
          "stepped": "纯文字 · 阶梯",
          "justified": "页面网格 · 满版",
          "column": "页面网格 · 竖排标题栏",
          "columns": "页面网格 · 6 栏",
          "vertical": "竖排 · 英文竖转",
          "foot": "标题 + 压脚",
          "grid": "网格",
          "split": "分割",
          "free": "自由"
        }
      },
      "layout.pick": {
        "label": "排法",
        "hint": "海报结构：第几种结构，后一半是左右镜像；纯文字：第几种字组；求解：一组版式里选第几个，1 是得分最高的。"
      },
      "layout.art": {
        "label": "画面位置",
        "hint": "居中：图不动，只排文字；求解：图的位置和大小也一起求，和文字对齐同一套网格。",
        "options": {
          "centre": "居中",
          "solve": "求解"
        }
      },
      "layout.ladder": {
        "label": "字号阶梯",
        "hint": "页面网格 · 6 栏的字号层级，按墨迹高度算：标题为 1，往下每一级是它的几分之几。放不下时自动换成更陡的阶梯。",
        "options": {
          "fifth": "平缓 1 : .67 : .44",
          "golden": "黄金 1 : .38 : .15",
          "two": "两级 1 : .12",
          "dense": "密集小端 1 : .26 : .1 : .065"
        }
      },
      "layout.pairing": {
        "label": "字体搭配",
        "hint": "竖排的标题和英文各用哪一种字体：标题宋体或黑体，英文衬线斜体、无衬线大写或等宽大写。",
        "options": {
          "songItalic": "宋体 + 衬线斜体",
          "heiGrotesk": "黑体 + 无衬线大写",
          "heiMono": "黑体 + 等宽大写",
          "songGrotesk": "宋体 + 无衬线大写"
        }
      },
      "layout.face": {
        "label": "字组字体",
        "hint": "咬合字组和「图 + 字组」用哪一组字体：标题的字体和粗细，配哪一种英文。长宋是宋体横向压窄到 72%。简体字库没有的繁体字自动换到繁体字库。",
        "options": {
          "auto": "自动（宋体 / 黑体 + 衬线斜体）",
          "songLightItalic": "细宋 + 衬线斜体",
          "songLightGrotesk": "细宋 + 细无衬线大写",
          "narrowSong": "长宋 + Poppins",
          "narrowSongLight": "细长宋 + Poppins 细体",
          "heiLightGrotesk": "细黑 + 细无衬线大写",
          "heiPoppins": "粗黑 + Poppins 大写",
          "heiMontserrat": "黑体 + Montserrat 大写",
          "heiOutfit": "粗黑 + Outfit",
          "heiRedHat": "粗黑 + Red Hat Display 大写"
        }
      },
      "layout.titleFrame": {
        "label": "标题框",
        "hint": "纯文字 · 咬合：标题单独一个框，铺满版心宽度。页边距是一个固定的数，标题框的上沿只对齐三个位置：页边距线、纸边、纸外一个页边距（出血）。其余的字守页边距，小字压在下边距上；两三个字的标题一字一行。",
        "options": {
          "off": "无",
          "margin": "上沿在页边距",
          "edge": "上沿贴纸边",
          "bleed": "出血一个页边距"
        }
      },
      "layout.turn": {
        "label": "转 90° 的小字",
        "hint": "纯文字 · 咬合：日期和西文、数字的小字排成一行，顺时针转 90°，挂在左上或右上角（外沿落在页边距线，上端落在上边距）；对角的下角压一行同样大小的横排小字来平衡。字组不动。标题框打开时不生效。",
        "options": {
          "off": "无",
          "right": "右边距",
          "left": "左边距"
        }
      },
      "layout.turnText": {
        "label": "转 90° 的内容",
        "hint": "转 90° 的那一行读什么：西文名（大写，和字组里的西文重复一次），日期横排压在对角；或日期和西文、数字的小字。",
        "options": {
          "name": "西文名",
          "date": "日期"
        }
      },
      "layout.corners": {
        "label": "标题四角",
        "hint": "图 + 字组：四个字的标题，一字一角，外沿都落在页边距线上；图在上下两排字之间的中轴上，离字 48。副标题在上边两字之间，小字和日期在下边两字之间。标题不是四个汉字时不生效。",
        "options": {
          "off": "无",
          "on": "四角"
        }
      },
      "layout.surround": {
        "label": "包围",
        "hint": "图 + 字组：图在纸面中间，四边各一个文本框，都贴着页边距线。标题在左上，西文名转 90° 立在右边并和图等高，其余小字竖排在左边，类别和日期在右下角压脚。图离四边的字 48。没有西文名或小字不足两段时不生效。半包围：图靠版心右上角，标题在左下，西文名在标题上面，小字和正文短句在左上，类别和日期在右下角压脚。贴边：图是画面的主体，贴在右下角的页边距上；标题和西文名在左上，类别和日期在右上，其余小字和正文短句在左下。对角：图在左上作主体，贴上边距和左边距；标题在右下，西文名在它上面；类别和日期在右上，其余小字和正文短句在左下。曲线：四块从上到下左右交替：标题和西文名在左上，图在右边作主体，其余小字和正文短句在左，类别和日期在右下。",
        "options": {
          "off": "无",
          "on": "包围",
          "half": "半包围",
          "edge": "贴边",
          "diagonal": "对角",
          "curve": "曲线"
        }
      },
      "layout.marks": {
        "label": "符号",
        "hint": "咬合字组里的符号是画出来的，不取自字体：高度等于旁边字的墨迹高度，粗细等于旁边字的笔画，离字一个小间距。",
        "options": {
          "none": "无",
          "date": "日期前 ↘",
          "info": "小字前 ○",
          "small": "日期前 ↘ + 小字前 ○",
          "disc": "标题后 ●",
          "ring": "标题后 ○",
          "arrow": "标题后 ↗"
        }
      },
      "layout.artScale": {
        "label": "图像大小",
        "hint": "居中时是图的缩放；求解时是图想占版心的面积（大小的平方）。"
      },
      "layout.columns": {
        "label": "栏"
      },
      "layout.rows": {
        "label": "行"
      },
      "layout.margin": {
        "label": "边距"
      },
      "layout.textSize": {
        "label": "字号"
      },
      "layout.showGrid": {
        "label": "显示网格"
      }
    },
    "palettes": {
      "paper-moss": "纸本 · 苔绿",
      "night-brass": "夜墨 · 黄铜",
      "hud-phosphor": "荧光屏",
      "clay-ink": "陶土 · 靛墨",
      "tide-signal": "潮汐 · 信号橙",
      "atom63-light": "Atom63 浅色（Geist）",
      "atom63-dark": "Atom63 深色（Geist）",
      "atom63-brand": "Atom63 品牌蓝（Geist）",
      "atom63-chart": "Atom63 图表色（Geist）",
      "signal-green": "荧光绿 · 黑",
      "plain-black": "白底 · 黑字",
      "black-signal": "黑底 · 荧光绿",
      "studio-white": "白底",
      "signal-blue": "信号蓝",
      "ref-black-white": "黑底 · 白字",
      "ref-forest-lemon": "墨绿底 · 柠檬黄字",
      "ref-lemon-black": "柠檬黄底 · 黑字",
      "ref-pink-black": "粉底 · 黑字",
      "ref-royal-white": "宝蓝底 · 白字",
      "ref-green-black": "绿底 · 黑字",
      "ref-violet-white": "紫底 · 白字",
      "ref-black-pink": "黑底 · 粉字",
      "ref-black-yellow-orange": "黑底 · 黄字 · 橙",
      "ref-white-red": "白底 · 红字",
      "ref-cream-blue": "米底 · 蓝字",
      "ref-white-violet-pink": "白底 · 紫字 · 粉红",
      "ref-grey-black": "浅灰底 · 黑字",
      "ref-rose-cream": "玫红底 · 米白字",
      "ref-magenta-black": "洋红底 · 黑字",
      "ref-green-yellow": "绿底 · 黄字",
      "ref-orange-black": "橙红底 · 黑字",
      "ref-grey-red": "浅灰底 · 红字",
      "ref-grey-blue": "浅灰底 · 蓝字",
      "ref-grey-wine-magenta": "灰底 · 酒红字 · 洋红"
    },
    "samples": {
      "sample:table-lamp": "台灯",
      "sample:chair": "椅子",
      "sample:pendant": "吊灯",
      "sample:side-table": "边几",
      "sample:lantern": "灯笼",
      "sample:camera": "相机",
      "sample:headphones": "耳机",
      "sample:sneaker": "球鞋",
      "sample:tote-bag": "托特包",
      "sample:soda-can": "易拉罐",
      "sample:moka-pot": "摩卡壶",
      "sample:monstera": "龟背竹",
      "sample:helmet": "头盔",
      "sample:tin-robot": "铁皮机器人",
      "sample:boombox": "录音机",
      "sample:power-drill": "电钻",
      "sample:pineapple": "菠萝",
      "sample:chips-bag": "薯片",
      "sample:donut": "甜甜圈",
      "sample:onigiri": "饭团",
      "sample:croissant": "可颂",
      "sample:broccoli": "西兰花",
      "sample:red-pepper": "红椒",
      "sample:banana": "香蕉",
      "sample:watermelon-slice": "西瓜",
      "sample:dancer": "舞者",
      "sample:swimmer": "游泳的人",
      "sample:stair": "楼梯",
      "sample:ridges": "山",
      "sample:pebbles": "石头",
      "sample:cloth": "红布",
      "sample:night-boat": "夜里的船",
      "sample:snow-umbrella": "雪里的伞",
      "sample:horse": "黑马",
      "sample:long-coat": "大衣背影",
      "sample:phone-off": "没挂好的电话",
      "sample:tulip": "快谢的郁金香",
      "sample:runner": "奔跑",
      "sample:wave": "浪"
    },
    "stats": {
      "ribs": "棱数",
      "tiles": "格子",
      "changed": "换掉",
      "glyphs": "字数",
      "rings": "圈数",
      "plates": "印版",
      "ink": "墨",
      "score": "得分",
      "solver": "解法",
      "head": "标题形态",
      "grid": "网格",
      "fill": "填充率",
      "svg": "SVG",
      "subject": "主体",
      "source": "来源",
      "tolerance": "容差",
      "stretched": "拉伸",
      "moved": "移动",
      "max shift": "最大位移",
      "levels": "层数",
      "lines": "线条",
      "labels": "标注",
      "signs": "招牌",
      "max stretch": "最大拉伸",
      "colours": "颜色",
      "regions": "分区",
      "rows": "行数",
      "glyph tiles": "字纹",
      "cells": "格数",
      "layout": "版式",
      "modules": "模块",
      "callouts": "引线",
      "zones": "区域"
    },
    "statValues": {
      "alpha": "透明通道",
      "backdrop": "纯色背景",
      "full frame": "整张"
    }
  },
  "tools": {
    "glyph-fill": {
      "name": "字符变图案",
      "description": "用一个字的轮廓当容器，用另一个字把它填满。",
      "inputs": {
        "container": "容器字",
        "fill": "填充字"
      },
      "params": {
        "glyph.detail": {
          "label": "细节",
          "hint": "网格细分。数值越高，填充字越小越多，轮廓越准。"
        },
        "glyph.fillScale": {
          "label": "缩放",
          "hint": "每个填充字相对格子的大小。>1 会互相叠压。"
        },
        "glyph.mode": {
          "label": "模式",
          "hint": "字号怎么变：全一样大、按覆盖率变化，或只沿边缘描一圈。",
          "options": {
            "uniform": "均匀",
            "coverage": "覆盖率",
            "edge": "描边"
          }
        },
        "glyph.threshold": {
          "label": "阈值",
          "hint": "格子被容器字盖住多少才放字。高 = 更瘦、边缘更干净。"
        },
        "palette.preset": {
          "hint": "整套配色；Atom63 预设会同时换成 DS 字体。"
        }
      },
      "presets": {
        "forest": "森 / 木",
        "light": "光 / 日月星",
        "ampersand": "& / AND",
        "rain": "雨 / 水",
        "layout-forest": "版式 · 森林笔记"
      }
    },
    "subject-mask": {
      "name": "主体抠图",
      "description": "上传一张白底或纯色背景的照片，抠出主体轮廓。其他图像工具都用这一层。",
      "inputs": {
        "subject": "主体图片"
      },
      "params": {
        "palette.preset": {
          "hint": "剪影和底的颜色。"
        },
        "mask.view": {
          "label": "显示",
          "hint": "看抠图结果的方式；检查模式用棋盘格暴露毛边；整张照片不抠图，保留原色。",
          "options": {
            "cutout": "抠图",
            "silhouette": "剪影",
            "outline": "轮廓",
            "check": "检查",
            "photo": "整张照片"
          }
        }
      },
      "presets": {
        "check": "检查 · 台灯",
        "cutout": "抠图 · 椅子",
        "silhouette": "剪影 · 吊灯",
        "outline": "轮廓 · 边几",
        "layout-pendant-overprint": "版式 · 吊灯叠印",
        "layout-solve": "版式 · 求解图文",
        "map-chair": "渐变映射 · 红椅子"
      }
    },
    "image-stretch": {
      "name": "图像拉伸",
      "description": "先抠出主体，再把主体切成网格，挑一部分格子沿一条像素缝拉长。",
      "inputs": {
        "subject": "主体图片"
      },
      "params": {
        "palette.preset": {
          "hint": "底色和标注颜色。"
        },
        "stretch.depth": {
          "label": "切分层数",
          "hint": "画面递归切几刀。多 = 碎而密的条带，少 = 几大块。"
        },
        "stretch.share": {
          "label": "拉丝占比",
          "hint": "被拉丝的格子占几成。0 原图不动，1 全部拉开。"
        },
        "stretch.reach": {
          "label": "拉丝长度",
          "hint": "每格从切口拉出的长度，占格子的比例。"
        },
        "stretch.direction": {
          "label": "竖 ↔ 横",
          "hint": "拉丝方向的比例：0 全竖向，1 全横向，中间混合。"
        },
        "stretch.overlay": {
          "label": "标注",
          "hint": "在拉丝格上加角码或序号倍率标注，做成说明图的感觉。",
          "options": {
            "none": "无",
            "marks": "角码",
            "label": "角码 + 序号倍率"
          }
        }
      },
      "presets": {
        "chair": "椅子 · 横拉",
        "table-lamp": "台灯 · 竖拉",
        "pendant": "吊灯 · 混合",
        "lantern": "灯笼 · 夜",
        "layout-chair": "版式 · 椅子竖排（网格）",
        "map-lamp": "渐变映射 · 台灯"
      }
    },
    "photo-glyph": {
      "name": "照片字形",
      "description": "先从照片里抠出主体，再用汉字或一句话把剪影（或剪影外的底）填满，可以直接取照片的颜色。",
      "inputs": {
        "fill": "填充字 / 句子",
        "subject": "主体图片"
      },
      "params": {
        "palette.preset": {
          "hint": "整套配色；Atom63 预设会同时换成 DS 字体。"
        },
        "photo.detail": {
          "label": "细节",
          "hint": "网格细分。数值越高，字越小越多，剪影越清楚。"
        },
        "photo.fillScale": {
          "label": "缩放",
          "hint": "每个字相对格子的大小。>1 会互相叠压。"
        },
        "photo.mode": {
          "label": "模式",
          "hint": "字号怎么变；明暗模式按照片亮度定字号，能看出体积。",
          "options": {
            "uniform": "均匀",
            "coverage": "覆盖率",
            "edge": "描边",
            "tone": "明暗"
          }
        },
        "photo.region": {
          "label": "填哪里",
          "hint": "字填在主体里，还是填在主体外的负形里。",
          "options": {
            "subject": "主体",
            "ground": "底 / 负形"
          }
        },
        "photo.colour": {
          "label": "颜色",
          "hint": "字用配色，还是取照片在那个位置的颜色。",
          "options": {
            "palette": "配色",
            "photo": "照片色"
          }
        }
      },
      "presets": {
        "lamp-tone": "台灯 · 照片色明暗",
        "chair-sentence": "椅子 · 一句话",
        "pendant-ground": "吊灯 · 负形",
        "lantern-tone": "灯笼 · 照片色",
        "layout-lamp-wrap": "版式 · 台灯"
      }
    },
    "photo-slice": {
      "name": "切片位移",
      "description": "把照片切成条、环或方格，主体中心保持不动，越往外切片滑得越远，方格成对互换位置。",
      "inputs": {
        "subject": "主体图片"
      },
      "params": {
        "palette.preset": {
          "hint": "底色和标注颜色。"
        },
        "slice.cut": {
          "label": "切法",
          "hint": "切成横条、竖条、围着主体的同心环，或方格网格（成对互换位置）。",
          "options": {
            "rows": "横条",
            "cols": "竖条",
            "rings": "同心环",
            "grid": "网格"
          }
        },
        "slice.count": {
          "label": "切片数",
          "hint": "切片数量（网格是每行几格）；这是唯一会重新洗牌切法的参数。"
        },
        "slice.shift": {
          "label": "位移",
          "hint": "每片错开多远；网格是换多少对、换多远。0 是原图，1 是最大位移。"
        },
        "slice.protect": {
          "label": "中心保护",
          "hint": "主体中心保持不动的比例，让主体还认得出来。"
        },
        "slice.ground": {
          "label": "画面",
          "hint": "切片背后放什么：纯底抠图、色块回声，或整张照片。",
          "options": {
            "cutout": "抠图",
            "echo": "色块回声",
            "photo": "整张照片"
          }
        }
      },
      "presets": {
        "lamp-rows": "台灯 · 横条",
        "chair-echo": "椅子 · 色块回声",
        "pendant-rings": "吊灯 · 同心环",
        "lantern-photo": "灯笼 · 整张照片",
        "lamp-grid": "台灯 · 网格互换",
        "lantern-grid": "灯笼 · 整张照片网格"
      }
    },
    "contour": {
      "name": "等高线",
      "description": "把照片里的主体（或几个字）堆成一座山，画成带海拔的等高线，也可以把一个字刻进山里当湖。",
      "inputs": {
        "subject": "主体图片",
        "peaks": "山字"
      },
      "params": {
        "palette.preset": {
          "hint": "整套配色，含底色、线色和强调色。"
        },
        "contour.source": {
          "label": "山从哪来",
          "hint": "山的来源：照片主体隆起成山，或用山字，或主体上再刻字；波纹是从主体边缘一圈圈等距向外扩散的水波。",
          "options": {
            "subject": "照片主体",
            "glyph": "文字",
            "carve": "主体 + 刻字",
            "ripple": "波纹"
          }
        },
        "contour.levels": {
          "label": "层数",
          "hint": "等高线条数。少 = 概括的大块，多 = 密的地形线。"
        },
        "contour.relief": {
          "label": "起伏",
          "hint": "地形噪声的强度。0 是平滑山丘，拉高出现褶皱和小山峰。"
        },
        "contour.spread": {
          "label": "山脚",
          "hint": "山脚向外铺多远。小 = 贴着轮廓，大 = 漫成一片原野。"
        },
        "contour.style": {
          "label": "画法",
          "hint": "同一张地形的画法：线稿、分层设色，或纸雕叠层。",
          "options": {
            "lines": "线",
            "bands": "分层设色",
            "paper": "纸雕"
          }
        }
      },
      "presets": {
        "lamp-carve": "台灯 · 刻字",
        "pendant-bands": "吊灯 · 分层设色",
        "side-table-paper": "边几 · 纸雕",
        "glyph-range": "山字 · 夜",
        "pendant-ripple": "吊灯 · 波纹",
        "lantern-ripple-paper": "灯笼 · 波纹纸雕",
        "layout-contour-song": "版式 · 等高宋体"
      }
    },
    "sign-wall": {
      "name": "店招墙",
      "description": "按图片里的东西编一面店招墙：店名拉伸撑满每块招牌，可以放在物体身后，或拼成物体的剪影。",
      "inputs": {
        "subject": "主体图片",
        "words": "店名词，主体写在最前"
      },
      "params": {
        "palette.preset": {
          "hint": "整体底色和字色。"
        },
        "sign.layout": {
          "label": "版式",
          "hint": "主体和招牌墙的关系：上下分开、站在墙前，或用招牌拼出剪影。",
          "options": {
            "split": "上图下招牌",
            "front": "招牌墙前",
            "fill": "拼成剪影"
          }
        },
        "sign.type": {
          "label": "字体",
          "hint": "招牌字体：黑宋混排更像真实街景。",
          "options": {
            "mix": "黑宋混排",
            "sans": "黑体",
            "song": "宋体"
          }
        },
        "sign.count": {
          "label": "招牌数",
          "hint": "招牌块数。多 = 更挤更热闹。"
        },
        "sign.skew": {
          "label": "大小悬殊",
          "hint": "招牌大小差多少。0 是均匀网格，1 是大招牌压小招牌。"
        },
        "sign.sub": {
          "label": "小字",
          "hint": "招牌上的小字行：营业时间、门牌或打码电话。",
          "options": {
            "none": "无",
            "hours": "营业时间",
            "address": "门牌",
            "phone": "电话（打码）"
          }
        },
        "sign.colour": {
          "label": "颜色",
          "hint": "招牌底色从哪来：照片里取色、街头油漆色，或跟着配色。",
          "options": {
            "photo": "取自照片",
            "street": "街头油漆",
            "palette": "跟配色"
          }
        }
      },
      "presets": {
        "lamp-split": "台灯 · 上图下招牌",
        "chair-front": "椅子 · 招牌墙前",
        "lantern-fill": "灯笼 · 拼成剪影",
        "pendant-street": "吊灯 · 街头油漆",
        "layout-sign-street": "版式 · 街招拼字"
      }
    },
    "region-pattern": {
      "name": "图案分区",
      "description": "按颜色把照片分成几块区域，每块按自己的深浅填一种黑白纹样，最深的一块留实色；纹样可以是几何，也可以是字。",
      "inputs": {
        "subject": "图片",
        "glyphs": "字纹"
      },
      "params": {
        "palette.preset": {
          "hint": "底色、纹样色和一块强调色。"
        },
        "region.count": {
          "label": "分区",
          "hint": "按颜色分几块。少 = 大块的版画感，多 = 细碎的拼贴。"
        },
        "region.simplify": {
          "label": "简化",
          "hint": "边缘简化。0 是贴着像素的锯齿边，拉高变成圆滑的大块。"
        },
        "region.scale": {
          "label": "纹样尺度",
          "hint": "纹样的基础间距（像素）。每块再按 seed 放大 1 到 3 倍。"
        },
        "region.library": {
          "label": "纹样库",
          "hint": "纹样库：几何线点格，全部用字，或几何里混一两块字纹。",
          "options": {
            "mixed": "混合",
            "geometric": "几何",
            "glyph": "字纹"
          }
        },
        "region.scope": {
          "label": "范围",
          "hint": "分整张照片，或只分主体（Subject Mask 抠出来），背景留底色。",
          "options": {
            "photo": "整张照片",
            "subject": "只要主体"
          }
        },
        "region.flow": {
          "label": "流动",
          "hint": "纹样沿自己的方向流动。从 0 拉到 1 正好走完整数格，做循环动画用。"
        }
      },
      "presets": {
        "lamp-mixed": "台灯 · 混合",
        "chair-subject": "椅子 · 只要主体",
        "lantern-glyphs": "灯笼 · 字纹",
        "side-table-pixel": "边几 · 像素边",
        "layout-region-wrap": "版式 · 图案分区"
      }
    },
    "micrographics": {
      "name": "微图形",
      "description": "在主体四周排满工业标签和 HUD 式的小字、条码、标记和读数，每个数值都从这张图里量出来。",
      "inputs": {
        "subject": "主体图片"
      },
      "params": {
        "palette.preset": {
          "hint": "整套配色：底色、小图形的墨色和强调色。"
        },
        "micro.flavor": {
          "label": "风格",
          "hint": "标签：浅底印刷感的产品标签。HUD：深色屏幕上的读数和准星。",
          "options": {
            "label": "工业标签",
            "hud": "HUD 读数"
          }
        },
        "micro.layout": {
          "label": "排布",
          "hint": "小图形放在哪：四角成簇、底部一条、两者都有，或单独收进组件卡片（密度决定 1、2 或 3 张，每张结构都不同）。",
          "options": {
            "corners": "四角",
            "strip": "底条",
            "both": "四角 + 底条",
            "widget": "组件"
          }
        },
        "micro.density": {
          "label": "密度",
          "hint": "每簇放几个模块、占几个角，引线也随之从 1 条加到 4 条。"
        },
        "micro.image": {
          "label": "图像",
          "hint": "主体图片的画法：原照片，或 1-bit 抖动、像素块、半调网点，像印在标签上或显示在屏幕上。",
          "options": {
            "photo": "照片",
            "dither": "抖动",
            "pixel": "像素",
            "halftone": "网点"
          }
        },
        "micro.script": {
          "label": "文字",
          "hint": "标签文字用英文、中文，或中英日混排。",
          "options": {
            "en": "英文",
            "zh": "中文",
            "mix": "中英日"
          }
        },
        "micro.boot": {
          "label": "启动",
          "hint": "开机动画进度：文字逐字打出、引线伸出、模块依次出现。1 = 全部显示。"
        }
      },
      "presets": {
        "lamp-label": "台灯 · 产品标签",
        "chair-strip": "椅子 · 底条规格",
        "lantern-hud": "灯笼 · HUD",
        "pendant-hud-zh": "吊灯 · 中文 HUD",
        "lamp-widget": "台灯 · 组件卡片",
        "donut-dither": "甜甜圈 · 抖动标签",
        "camera-pixel-hud": "相机 · 像素 HUD",
        "lantern-widgets-hud": "灯笼 · HUD 组件墙"
      }
    },
    "tape": {
      "name": "胶带",
      "description": "撕下来的一截胶带，或一枚回形针，用来把东西固定在画面上。",
      "inputs": {},
      "params": {
        "palette.preset": {
          "hint": "只有底色跟着变，胶带是它自己的颜色。"
        },
        "tape.kind": {
          "label": "种类",
          "options": {
            "masking": "美纹纸",
            "kraft": "牛皮纸",
            "duct": "布基",
            "clear": "透明",
            "matte": "磨砂",
            "black": "黑色电工",
            "white": "白布基",
            "clip": "回形针"
          }
        },
        "tape.length": {
          "label": "长度",
          "hint": "是宽度的几倍。放到画面上以后，长短由框决定。"
        }
      },
      "presets": {
        "masking": "美纹纸",
        "kraft": "牛皮纸",
        "duct": "布基",
        "clear": "透明",
        "matte": "磨砂",
        "black": "黑色电工",
        "white": "白布基",
        "clip": "回形针"
      }
    },
    "sticker": {
      "name": "贴纸",
      "description": "圆贴、爆炸贴、标签，或把照片主体抠成白边贴纸，边角可以翘起来。",
      "inputs": {
        "words": "文字",
        "note": "小字",
        "subject": "照片"
      },
      "params": {
        "palette.preset": {
          "hint": "贴纸的颜色和底色。"
        },
        "sticker.shape": {
          "label": "形状",
          "hint": "抠图用照片的主体，其他形状用文字。",
          "options": {
            "circle": "圆",
            "burst": "爆炸",
            "label": "标签",
            "cutout": "抠图"
          }
        },
        "sticker.color": {
          "label": "颜色",
          "options": {
            "accent": "强调色",
            "ink": "墨色",
            "secondary": "辅色",
            "white": "白",
            "holo": "镭射"
          }
        },
        "sticker.peel": {
          "label": "翘边",
          "hint": "一个角离开纸面多少。"
        },
        "sticker.corner": {
          "label": "翘起的角",
          "options": {
            "bottom-right": "右下",
            "bottom-left": "左下",
            "top-left": "左上",
            "top-right": "右上"
          }
        },
        "sticker.gloss": {
          "label": "反光"
        }
      },
      "presets": {
        "free": "圆贴 · 免费",
        "burst": "爆炸贴 · 不卖",
        "fragile": "标签 · 易碎",
        "holo": "镭射 · 9",
        "camera": "抠图 · 相机"
      }
    },
    "type-cone": {
      "name": "锥面字",
      "description": "一个词一层，绕着锥体转，相邻两层方向相反。转满半圈正好接上，可以无缝循环。",
      "inputs": {
        "words": "字（一个空格一层，最多八层）",
        "top": "顶上（* 是星）"
      },
      "params": {
        "palette.preset": {
          "hint": "字、锥体和底色。"
        },
        "cone.turn": {
          "label": "转动",
          "hint": "转了几个半圈。转到整数，画面和 0 一样，所以能无缝循环。"
        },
        "cone.taper": {
          "label": "锥度",
          "hint": "1 是锥体，0 是直筒。"
        },
        "cone.tilt": {
          "label": "俯视",
          "hint": "从多高的地方看下去，越大弧线越弯。"
        },
        "cone.band": {
          "label": "字带高度"
        },
        "cone.lines": {
          "label": "横线",
          "hint": "每层几条，0 是没有。"
        },
        "cone.face": {
          "label": "字体",
          "options": {
            "heavy": "粗黑",
            "narrow": "窄体",
            "wide": "宽体",
            "black": "特粗",
            "hanWide": "中文宽体"
          }
        }
      },
      "presets": {
        "tree": "ROCK AROUND THE TREE",
        "hill": "一层一层往上爬",
        "tin": "罐子",
        "cone": "甜筒"
      }
    },
    "data-chart": {
      "name": "数据图",
      "description": "几行字排成表格、时间轴、柱状图、赛道或网格，长短按真实数据算。",
      "inputs": {
        "rows": "内容（两个空格分列，行首 * 突出，# 是表头）"
      },
      "params": {
        "palette.preset": {
          "hint": "字、柱子和底色。"
        },
        "chart.kind": {
          "label": "结构",
          "hint": "同样几行字，换一种排法。时间轴读第一列的时间，柱状图读名字后面的第一个数字。",
          "options": {
            "table": "表格",
            "timeline": "时间轴",
            "bars": "柱状图",
            "lanes": "赛道",
            "grid": "网格"
          }
        },
        "chart.run": {
          "label": "方向",
          "hint": "表格总是一行一条；「分开」把字放到两边，中间空给图片；「左半」「右半」把字放在一边，线继续穿过另一边。",
          "options": {
            "across": "横",
            "down": "竖",
            "parted": "分开",
            "start": "左半",
            "end": "右半"
          }
        },
        "chart.fill": {
          "label": "填充",
          "hint": "单色只用墨，反白只用纸的颜色，放在色块或照片上。",
          "options": {
            "open": "线",
            "solid": "实心",
            "mono": "单色",
            "reversed": "反白"
          }
        },
        "chart.line": {
          "label": "线粗",
          "hint": "分开两行、两格的线。"
        },
        "chart.face": {
          "label": "字体",
          "options": {
            "sans": "黑体",
            "narrow": "窄体",
            "wide": "宽体",
            "mono": "等宽",
            "serif": "宋体"
          }
        },
        "chart.grow": {
          "label": "画出",
          "hint": "从 0 到 1 一行一行画出来，可以放到时间轴上。"
        }
      },
      "presets": {
        "table": "表格 · 末班船",
        "timeline": "时间轴 · 一晚上",
        "bars": "柱状图 · 咖啡",
        "lanes": "赛道 · 夜游",
        "grid": "网格 · 做面包",
        "day": "竖时间轴 · 一晚上"
      }
    },
    "merged-outline": {
      "name": "融边字",
      "description": "字和小图形外面套一圈圈等宽的色带，挨得近的融成一块，最外圈就是这个词自己的形状。",
      "inputs": {
        "word": "字（空格换行）"
      },
      "params": {
        "merge.bands": {
          "label": "圈数",
          "hint": "字外面有几圈颜色。每两圈之后空一圈，露出底色。"
        },
        "merge.width": {
          "label": "带宽"
        },
        "merge.loose": {
          "label": "松散",
          "hint": "0 是排整齐，越大每个字越歪、大小越不同。"
        },
        "merge.shapes": {
          "label": "小图形",
          "options": {
            "mixed": "混合",
            "none": "没有",
            "dots": "圆点",
            "sparks": "星光",
            "flowers": "花",
            "drops": "水滴"
          }
        },
        "merge.push": {
          "label": "外推",
          "hint": "色带从字里往外走。推到整数，画面和 0 一样，所以能无缝循环。"
        },
        "merge.face": {
          "label": "字体",
          "options": {
            "heavy": "粗黑",
            "narrow": "窄体",
            "wide": "宽体",
            "black": "特粗",
            "hanWide": "中文宽体"
          }
        }
      },
      "presets": {
        "play": "一起玩 · 小图形",
        "hum": "HUM · 一圈圈",
        "rain": "下雨天 · 水滴",
        "fruit": "RIPE · 贴纸"
      }
    },
    "type-void": {
      "name": "空心字",
      "description": "几个大字围着一个空的形状，从形状撑到纸边。空的地方靠近哪边，那边的字就压短，另一边拉长。每半边三到六个字最好认。",
      "inputs": {
        "word": "字（上下各一半）"
      },
      "params": {
        "void.shape": {
          "label": "空的形状",
          "options": {
            "circle": "圆",
            "square": "方",
            "flower": "花",
            "star": "星",
            "diamond": "菱形"
          }
        },
        "void.size": {
          "label": "大小"
        },
        "void.away": {
          "label": "偏离",
          "hint": "空的形状离中间多远。0 是正中间。"
        },
        "void.orbit": {
          "label": "绕行",
          "hint": "空的形状往哪边偏，一圈是 1，字跟着变长变短。推到整数，画面和 0 一样，所以能无缝循环。偏离是 0 的时候不动。"
        },
        "void.look": {
          "label": "样子",
          "options": {
            "letters": "只有字",
            "cells": "每个字一块颜色"
          }
        },
        "void.face": {
          "label": "字体",
          "options": {
            "heavy": "粗黑",
            "narrow": "窄体",
            "wide": "宽体",
            "black": "特粗",
            "hanWide": "中文宽体"
          }
        }
      },
      "presets": {
        "open": "OPEN SPACE · 圆",
        "moon": "MOON · 只有字",
        "table": "ROUND TABLE · 花",
        "door": "下雨了 别出门 · 方"
      }
    },
    "pattern-ground": {
      "name": "图案底",
      "description": "条纹、编带、色环、几何零件和地层五种满版图案，可以藏一个字：字里的条纹转向、颜色换掉，或者地层错位。",
      "inputs": {
        "word": "藏的字，可不填（空格换行）"
      },
      "params": {
        "palette.preset": {
          "hint": "图案用四种颜色。编带、色环和几何零件里有字的时候，底用两种，字用另外两种。"
        },
        "pattern.kind": {
          "label": "图案",
          "options": {
            "stripes": "条纹",
            "braid": "编带",
            "rings": "色环",
            "parts": "几何零件",
            "strata": "地层"
          }
        },
        "pattern.count": {
          "label": "数量",
          "hint": "横着排几格；编带和地层是竖着有几条。"
        },
        "pattern.fine": {
          "label": "细度",
          "hint": "每一格里有几条线、几圈环，或几股带子。"
        },
        "pattern.weight": {
          "label": "粗细"
        },
        "pattern.change": {
          "label": "变化",
          "hint": "0 是每一格都一样，越大方向、大小和颜色越不同。编带是越大越紧。条纹里有字的时候，只有字在变。"
        },
        "pattern.shift": {
          "label": "推移",
          "hint": "推到整数，画面和 0 一样，所以能无缝循环。"
        }
      },
      "presets": {
        "turn": "转 · 条纹",
        "patchwork": "条纹拼布",
        "braid": "编带",
        "targets": "OK · 色环",
        "parts": "几何零件",
        "strata": "山 · 地层"
      }
    },
    "type-flake": {
      "name": "字雪花",
      "description": "每条臂上写同一个词，一次转一条臂，转到一半换一套字体，外面一圈圈等距的线往外走。",
      "inputs": {
        "word": "臂上的字（从中心往外读）"
      },
      "params": {
        "palette.preset": {
          "hint": "字、线和底色。"
        },
        "flake.turn": {
          "label": "转动",
          "hint": "转过了几条臂。每 3 次画面和开头一样，所以从 0 走到 3 能无缝循环。"
        },
        "flake.arms": {
          "label": "几条臂"
        },
        "flake.lines": {
          "label": "外圈的线",
          "hint": "0 是没有。"
        },
        "flake.gap": {
          "label": "线距"
        },
        "flake.twigs": {
          "label": "枝杈",
          "hint": "枝杈伸多长，0 是没有。"
        },
        "flake.face": {
          "label": "字体",
          "hint": "选一种字体，转的时候就不换。",
          "options": {
            "mixed": "每条臂不同",
            "heavy": "粗黑",
            "narrow": "窄体",
            "wide": "宽体",
            "black": "特粗",
            "hanWide": "中文宽体"
          }
        }
      },
      "presets": {
        "snow": "SNOW",
        "han": "大雪",
        "bloom": "BLOOM",
        "spin": "GO"
      }
    },
    "type-rings": {
      "name": "字环",
      "description": "一圈圈字从球后面往外推，推满一圈正好接上，可以无缝循环。",
      "inputs": {
        "ring": "圈上的字",
        "ball": "球上的字"
      },
      "params": {
        "palette.preset": {
          "hint": "字、球和底色。"
        },
        "rings.push": {
          "label": "外推",
          "hint": "往外推了几圈。推到整数，画面和 0 一样，所以能无缝循环。"
        },
        "rings.letters": {
          "label": "每圈字数",
          "hint": "取词长的整数倍。字越多，圈越密。"
        },
        "rings.ball": {
          "label": "球的大小",
          "hint": "0 是没有球，字从中心长出来。"
        },
        "rings.bounce": {
          "label": "弹动",
          "hint": "每推出一圈，球跟着弹一下。"
        },
        "rings.shade": {
          "label": "网点阴影"
        },
        "rings.face": {
          "label": "字体",
          "options": {
            "heavy": "粗黑",
            "narrow": "窄体",
            "wide": "宽体",
            "black": "特粗",
            "hanWide": "中文宽体"
          }
        }
      },
      "presets": {
        "ho": "HO HO HO",
        "echo": "回声",
        "tunnel": "OUT 隧道",
        "orbit": "绕一圈"
      }
    },
    "object": {
      "name": "小物件",
      "description": "夹子、图钉、撕下的纸、吊牌、邮票和小票，都是抠好的照片，直接放在画面上。",
      "inputs": {},
      "params": {
        "palette.preset": {
          "hint": "只有底色跟着变，小物件是它自己的颜色。"
        },
        "object.kind": {
          "label": "种类",
          "options": {
            "paper-clip": "回形针",
            "binder-clip": "长尾夹",
            "push-pin": "图钉",
            "torn-paper": "撕下的白纸",
            "torn-kraft": "撕下的牛皮纸",
            "hang-tag": "吊牌",
            "stamp": "空白邮票",
            "receipt": "空白小票"
          }
        },
        "object.shadow": {
          "label": "投影"
        }
      },
      "presets": {
        "paper-clip": "回形针",
        "binder-clip": "长尾夹",
        "push-pin": "图钉",
        "torn-paper": "撕下的白纸",
        "torn-kraft": "撕下的牛皮纸",
        "hang-tag": "吊牌",
        "stamp": "空白邮票",
        "receipt": "空白小票"
      }
    },
    "ribbed-glass": {
      "name": "长虹玻璃",
      "description": "一块压花玻璃盖在画面上，下面的照片和字被一条条棱折开。",
      "inputs": {},
      "params": {
        "palette.preset": {
          "hint": "只有底色跟着变，玻璃没有自己的颜色。"
        },
        "glass.kind": {
          "label": "花纹",
          "options": {
            "reeds": "竖棱",
            "steps": "横棱",
            "waves": "水波",
            "blocks": "方格"
          }
        },
        "glass.rib": {
          "label": "棱宽",
          "hint": "一条棱有多宽，画面像素。"
        },
        "glass.bend": {
          "label": "折射",
          "hint": "往右，下面的画面被折开得更远。"
        },
        "glass.frost": {
          "label": "磨砂",
          "hint": "玻璃后面有多糊。"
        },
        "glass.fade": {
          "label": "渐入",
          "hint": "从左边（横棱是从上边）起，用多长一段从平玻璃过渡到压花。0 是一刀切。"
        },
        "glass.tall": {
          "label": "高宽比",
          "hint": "高是宽的几倍。放到画面上以后由框决定。"
        }
      },
      "presets": {
        "reeds": "竖棱",
        "fine": "细棱",
        "fade": "竖棱渐入",
        "steps": "横棱",
        "waves": "水波",
        "blocks": "方格"
      }
    },
    "photo-tiles": {
      "name": "宫格照片",
      "description": "一张照片切成宫格，用一两种油墨印：有的格子留在原位，有的换成特写、反色或色块。",
      "inputs": {
        "subject": "照片"
      },
      "params": {
        "palette.preset": {
          "hint": "墨色、第二色和底色。"
        },
        "tiles.columns": {
          "label": "列数",
          "hint": "横向切成几格，行数跟着算。"
        },
        "tiles.change": {
          "label": "替换",
          "hint": "多少格子换成特写、反色或色块。0 是完整的照片。"
        },
        "tiles.gap": {
          "label": "缝",
          "hint": "格子之间露出多少底色。"
        },
        "tiles.method": {
          "label": "印法",
          "options": {
            "grit": "胶印颗粒",
            "copier": "复印",
            "newsprint": "粗网点",
            "stipple": "散点",
            "laid": "刻线"
          }
        },
        "tiles.tone": {
          "label": "墨量",
          "hint": "往右墨更多，往左露出更多纸。"
        },
        "tiles.cut": {
          "label": "切法",
          "hint": "等分、不等分，或者每格都是整张照片。",
          "options": {
            "even": "等分",
            "uneven": "不等分",
            "repeat": "重复"
          }
        }
      },
      "presets": {
        "runner": "奔跑 · 五列",
        "swimmer": "游泳的人 · 蓝",
        "dancer": "舞者 · 两列",
        "wave": "浪 · 细格",
        "crowd": "重复 · 奔跑",
        "uneven": "不等分 · 楼梯"
      }
    },
    "construction": {
      "name": "构造线",
      "description": "把版面自己的结构画出来：边线、节点、尺寸或射线，都从画面上的元素算出来，元素动，线跟着动。",
      "inputs": {},
      "params": {
        "palette.preset": {
          "hint": "线的颜色从配色里取。"
        },
        "lines.style": {
          "label": "画法",
          "options": {
            "edges": "边线",
            "nodes": "节点",
            "measure": "尺寸",
            "rays": "射线"
          }
        },
        "lines.count": {
          "label": "元素数",
          "hint": "从最大的元素数起，给几个画线。"
        },
        "lines.reach": {
          "label": "延伸",
          "hint": "线超出元素多远，1 是一直到纸边。"
        },
        "lines.weight": {
          "label": "线宽"
        },
        "lines.color": {
          "label": "颜色",
          "options": {
            "accent": "强调色",
            "ink": "墨色",
            "secondary": "第二色"
          }
        },
        "lines.numbers": {
          "label": "数字",
          "hint": "写上真实的位置、尺寸或角度，单位是画面像素和度。"
        }
      },
      "presets": {
        "edges": "边线",
        "nodes": "节点",
        "measure": "尺寸",
        "rays": "射线"
      }
    },
    "drawing": {
      "name": "手绘插图",
      "description": "撕纸、油画棒、水墨、彩笔和颜料的小插图，都是抠好的，直接放在画面上。",
      "inputs": {},
      "params": {
        "palette.preset": {
          "hint": "只有底色跟着变，插图是它自己的颜色。"
        },
        "drawing.kind": {
          "label": "插图",
          "options": {
            "diver": "跳水的人",
            "cyclist": "骑车的人",
            "trumpeter": "吹小号的人",
            "hug": "抱在一起",
            "tightrope": "走钢丝的人",
            "umbrella": "打伞的人",
            "whale": "鲸鱼",
            "crow": "乌鸦",
            "crab": "螃蟹",
            "fishbone": "鱼骨头",
            "record-player": "唱片机",
            "bottle": "酒瓶和杯子",
            "alarm-clock": "闹钟",
            "shout": "大喊的人",
            "lion": "狮子",
            "crocodile": "鳄鱼",
            "spider": "蜘蛛",
            "snail": "蜗牛",
            "dinosaur": "恐龙",
            "telephone": "电话",
            "mug": "杯子",
            "cake": "蛋糕",
            "faller": "摔倒的人",
            "dancers": "跳舞的两个人",
            "sofa": "一个人搬沙发",
            "radish-hug": "抱萝卜的人",
            "tuba": "吹大号的人",
            "fig": "无花果",
            "poppy": "虞美人",
            "tick": "对勾",
            "cross": "叉",
            "loop-arrow": "绕圈的箭头",
            "speech-bubble": "对话框",
            "frame": "画框",
            "asterisk": "星号",
            "ring": "圆圈"
          }
        }
      },
      "presets": {
        "diver": "跳水的人",
        "cyclist": "骑车的人",
        "trumpeter": "吹小号的人",
        "hug": "抱在一起",
        "tightrope": "走钢丝的人",
        "umbrella": "打伞的人",
        "whale": "鲸鱼",
        "crow": "乌鸦",
        "crab": "螃蟹",
        "fishbone": "鱼骨头",
        "record-player": "唱片机",
        "bottle": "酒瓶和杯子",
        "alarm-clock": "闹钟",
        "shout": "大喊的人",
        "lion": "狮子",
        "crocodile": "鳄鱼",
        "spider": "蜘蛛",
        "snail": "蜗牛",
        "dinosaur": "恐龙",
        "telephone": "电话",
        "mug": "杯子",
        "cake": "蛋糕",
        "faller": "摔倒的人",
        "dancers": "跳舞的两个人",
        "sofa": "一个人搬沙发",
        "radish-hug": "抱萝卜的人",
        "tuba": "吹大号的人",
        "fig": "无花果",
        "poppy": "虞美人",
        "tick": "对勾",
        "cross": "叉",
        "loop-arrow": "绕圈的箭头",
        "speech-bubble": "对话框",
        "frame": "画框",
        "asterisk": "星号",
        "ring": "圆圈"
      }
    },
    "cut-card": {
      "name": "裁切卡纸",
      "description": "一张手工裁出形状的半透明卡纸，压在大字上，下面的字透成浅色。",
      "inputs": {},
      "params": {
        "palette.preset": {
          "hint": "只有底色跟着变，卡纸是它自己的颜色。"
        },
        "card.shape": {
          "label": "形状",
          "hint": "随机裁：换一个 seed 就换一个形状。",
          "options": {
            "free": "随机裁",
            "stairs": "台阶",
            "step": "缺角",
            "flag": "旗",
            "comb": "开缝",
            "bite": "楔口"
          }
        },
        "card.tall": {
          "label": "高宽比",
          "hint": "高是宽的几倍。放到画面上以后由框决定。"
        },
        "card.crooked": {
          "label": "手裁感",
          "hint": "0 是用尺子裁的。"
        },
        "card.stock": {
          "label": "材质",
          "options": {
            "corrugated": "瓦楞",
            "board": "再生纸板",
            "smooth": "光面卡纸"
          }
        },
        "card.color": {
          "label": "颜色",
          "options": {
            "brown": "棕",
            "grey": "灰",
            "white": "白",
            "black": "黑",
            "red": "红",
            "yellow": "黄",
            "green": "绿",
            "blue": "蓝"
          }
        },
        "card.clear": {
          "label": "透出",
          "hint": "卡纸下面的画面有多清楚。深色卡纸透成浅色，浅色卡纸透成深色。"
        }
      },
      "presets": {
        "free": "随机裁",
        "stairs": "台阶",
        "step": "缺角",
        "flag": "旗",
        "comb": "开缝",
        "bite": "楔口"
      }
    },
    "overlay-sheet": {
      "name": "叠纸",
      "description": "一张小一号的半透明纸盖在画面上，用同样的内容排另一套版。",
      "inputs": {
        "title": "标题",
        "latin": "副标题",
        "list": "清单",
        "note": "小字",
        "mark": "大号数字"
      },
      "params": {
        "palette.preset": {
          "hint": "字色和底色。"
        },
        "sheet.follow": {
          "label": "跟随画面文字",
          "hint": "空着的地方用画面上的文字，画面改了它也跟着改。"
        },
        "sheet.thick": {
          "label": "厚度",
          "hint": "越厚，边和影子越重，下面的画面也越糊。",
          "options": {
            "thin": "薄",
            "medium": "中",
            "thick": "厚"
          }
        },
        "sheet.cover": {
          "label": "遮盖",
          "hint": "往右更像纸，往左更透。"
        },
        "sheet.soft": {
          "label": "模糊",
          "hint": "纸下面的画面有多糊。"
        },
        "sheet.stock": {
          "label": "纸色",
          "options": {
            "white": "白",
            "warm": "暖白",
            "cool": "冷白"
          }
        },
        "sheet.type": {
          "label": "字色",
          "options": {
            "ink": "深色",
            "accent": "强调色"
          }
        }
      },
      "presets": {
        "follow": "跟随画面",
        "timetable": "时间表 · 五十米",
        "inventory": "清单 · 捡来的"
      }
    },
    "photo-print": {
      "name": "照片印法",
      "description": "把照片印成油墨：网点、分色、水墨或复印，默认跟着页面的纸走。",
      "inputs": {
        "subject": "照片"
      },
      "params": {
        "palette.preset": {
          "hint": "墨色、第二色和底色。"
        },
        "print.method": {
          "label": "印法",
          "hint": "跟随纸张：页面用什么纸，就用那种纸的印法。",
          "options": {
            "paper": "跟随纸张",
            "duotone": "双色调",
            "stipple": "散点",
            "grit": "胶印颗粒",
            "spiral": "一根线",
            "riso": "孔版",
            "xuan": "水墨",
            "map": "平涂分色",
            "newsprint": "粗网点",
            "copier": "复印",
            "cotton": "压凹",
            "paste": "墙贴",
            "screen": "丝网",
            "board": "灰板丝网",
            "black": "黑卡白墨",
            "laid": "刻线",
            "corrugated": "纸箱粗网",
            "thermal": "热敏",
            "carbon": "复写",
            "blueprint": "晒图",
            "form": "针打",
            "gold": "洒金水墨",
            "pearl": "细网点"
          }
        },
        "print.area": {
          "label": "范围",
          "hint": "印整张照片，还是只印主体。自动：压凹、丝网、黑卡和晒图只印主体。",
          "options": {
            "auto": "自动",
            "whole": "整张",
            "subject": "主体"
          }
        },
        "print.tone": {
          "label": "墨量",
          "hint": "往右墨更多，往左露出更多纸。"
        },
        "print.cell": {
          "label": "网点大小",
          "hint": "网点、颗粒和错版的大小；用线画的印法是线和线的间距。"
        },
        "print.move": {
          "label": "拖影",
          "hint": "照片像按快门时晃动过，朝这个方向拖开。",
          "options": {
            "still": "不动",
            "across": "横向",
            "down": "竖向",
            "rising": "斜向上",
            "falling": "斜向下"
          }
        },
        "print.second": {
          "label": "第二色",
          "hint": "孔版和压凹：照片里和强调色相近的部分用第二种墨。双色调：第二种墨给中间调染色。"
        }
      },
      "presets": {
        "swimmer": "孔版 · 游泳的人",
        "stair": "复印 · 楼梯",
        "dancer": "丝网 · 舞者",
        "ridges": "平涂分色 · 山",
        "pebbles": "粗网点 · 石头",
        "cloth": "水墨 · 红布",
        "night-boat": "墙贴 · 夜里的船",
        "umbrella": "压凹 · 雪里的伞",
        "moving": "双色调 · 拖影",
        "grains": "散点 · 舞者",
        "grit": "胶印颗粒 · 奔跑",
        "one-line": "一根线 · 红布"
      }
    },
    "lettering": {
      "name": "标题字",
      "description": "输入几个字，一笔一笔搭成一组标题字。同一行的字占一样大的方格，笔画之间的缝和字与字的距离用同一个单位。前五套画法会让笔画长满，只留一条细缝。",
      "inputs": {
        "words": "字，空格换行",
        "latin": "下面的英文",
        "tag": "英文后面的小标签"
      },
      "params": {
        "palette.preset": {
          "hint": "字用墨色；英文用强调色，不够清楚时也用墨色。"
        },
        "lettering.style": {
          "label": "风格",
          "hint": "七套画法用的是同一副骨架。",
          "options": {
            "full": "满黑",
            "rake": "大斜",
            "boot": "折脚",
            "octa": "八角",
            "dash": "斜黑",
            "block": "厚方",
            "soft": "圆角"
          }
        },
        "lettering.weight": {
          "label": "粗细",
          "hint": "笔画多、放不下的时候会自己变细。用现成字体补的字不会变。"
        },
        "lettering.lean": {
          "label": "倾斜"
        },
        "lettering.step": {
          "label": "错落",
          "hint": "每个字比前一个低多少。"
        },
        "lettering.surprise": {
          "label": "一个意外",
          "options": {
            "none": "没有",
            "shutter": "百叶",
            "slice": "切开",
            "waterline": "水线",
            "inline": "内线"
          }
        },
        "lettering.amount": {
          "label": "意外的程度"
        }
      },
      "presets": {
        "stall": "夜班面馆",
        "rush": "大步向前",
        "continued": "未完待续",
        "signal": "满格信号",
        "lucky": "好运连连",
        "fall": "自由落体",
        "tomorrow": "明天见",
        "sunrise": "日出"
      }
    },
  }
}
