import os
import glob
from PIL import Image, ImageDraw, ImageFont

def generate_image(text, font_path, output_path, font_size=50, margin=50, line_spacing=10):
    if not os.path.exists(font_path):
        print(f"Font not found: {font_path}")
        return

    try:
        font = ImageFont.truetype(font_path, font_size)
    except Exception as e:
        print(f"Error loading font {font_path}: {e}")
        return

    # Calculate image size
    lines = text.strip().split('\n')
    max_width = 0
    total_height = margin * 2

    # Draw dummy to get sizes
    dummy_img = Image.new('RGBA', (1, 1))
    dummy_draw = ImageDraw.Draw(dummy_img)

    line_heights = []
    for line in lines:
        try:
            bbox = dummy_draw.textbbox((0, 0), line, font=font)
        except Exception as e:
            print(f"Error measuring text with font {font_path}: {e}")
            return

        width = bbox[2] - bbox[0]
        height = bbox[3] - bbox[1]
        max_width = max(max_width, width)
        line_heights.append(height)
        total_height += height + line_spacing

    total_height -= line_spacing # Remove last spacing
    
    width = max_width + margin * 2
    
    # Create background (RGBA, transparent)
    image = Image.new('RGBA', (width, total_height), (255, 255, 255, 0))
    draw = ImageDraw.Draw(image)

    # Draw text
    y = margin
    for i, line in enumerate(lines):
        line_height = line_heights[i]
        # Center text horizontally
        bbox = draw.textbbox((0, 0), line, font=font)
        line_width = bbox[2] - bbox[0]
        x = (width - line_width) // 2
        
        draw.text((x, y), line, font=font, fill=(0, 0, 0))
        y += line_height + line_spacing

    image.save(output_path)
    print(f"Generated {output_path}")

text_content = """在人海中相遇，
在時光裡相知，
也在歲月的陪伴裡，
確認了彼此的人生方向。
懷著感恩之心，
我們決定共結連理，
攜手邁向人生的新篇章。
誠摯與您分享，
這份溫暖而珍貴的幸福。
余俊緯&林雋若"""

font_dir = "fonts"
output_dir = "images"
os.makedirs(output_dir, exist_ok=True)

fonts = glob.glob(os.path.join(font_dir, "*.ttf"))

if not fonts:
    print(f"No fonts found in {font_dir}")
else:
    print(f"Found {len(fonts)} fonts: {fonts}")

for font_path in fonts:
    font_name = os.path.basename(font_path)
    # Create output filename: output_FontName.png
    output_name = os.path.join(
        output_dir, f"output_{os.path.splitext(font_name)[0]}.png"
    )
    
    print(f"Processing {font_name}...")
    generate_image(text_content, font_path, output_name)
