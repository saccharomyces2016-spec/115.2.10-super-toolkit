from PIL import Image
import os
import glob

def remove_white_background(image_path):
    try:
        img = Image.open(image_path)
        img = img.convert("RGBA")
        
        datas = img.getdata()
        newData = []
        
        # Threshold for "white"
        threshold = 240
        
        for item in datas:
            # item is (R, G, B, A)
            if item[0] > threshold and item[1] > threshold and item[2] > threshold:
                # Make it transparent
                newData.append((255, 255, 255, 0))
            else:
                newData.append(item)
        
        img.putdata(newData)
        img.save(image_path, "PNG")
        print(f"Processed: {image_path}")
        
    except Exception as e:
        print(f"Error processing {image_path}: {e}")

image_dir = "images"
files = glob.glob(os.path.join(image_dir, "*.png"))

print(f"Found {len(files)} images to process in {image_dir}...")

for f in files:
    remove_white_background(f)

print("Done.")
