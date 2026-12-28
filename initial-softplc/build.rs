use std::env;
use std::fs;
use std::path::PathBuf;

const UAC_MANIFEST: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0" xmlns:asmv3="urn:schemas-microsoft-com:asm.v3">
  <assemblyIdentity version="1.0.0.0" processorArchitecture="amd64" name="InitialWCS.InitialSoftPLC" type="win32"/>
  <description>Initial SoftPLC — Virtual FX5U SLMP Server &amp; GX Simulator3 IP Bridge</description>
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3">
    <security>
      <requestedPrivileges>
        <requestedExecutionLevel level="requireAdministrator" uiAccess="false"/>
      </requestedPrivileges>
    </security>
  </trustInfo>
  <asmv3:application>
    <asmv3:windowsSettings>
      <dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true/PM</dpiAware>
      <dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">PerMonitorV2</dpiAwareness>
    </asmv3:windowsSettings>
  </asmv3:application>
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1">
    <application>
      <supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/>
      <supportedOS Id="{1f676c76-80e1-4239-95bb-83d0f6d0da78}"/>
    </application>
  </compatibility>
</assembly>
"#;

fn push_dir_header(buf: &mut Vec<u8>, num_id: u16) {
    buf.extend_from_slice(&0u32.to_le_bytes()); // Characteristics
    buf.extend_from_slice(&0u32.to_le_bytes()); // TimeDateStamp
    buf.extend_from_slice(&0u16.to_le_bytes()); // MajorVersion
    buf.extend_from_slice(&0u16.to_le_bytes()); // MinorVersion
    buf.extend_from_slice(&0u16.to_le_bytes()); // NumberOfNamedEntries
    buf.extend_from_slice(&num_id.to_le_bytes());
}

fn push_dir_entry(buf: &mut Vec<u8>, id: u32, offset: u32, is_dir: bool) {
    buf.extend_from_slice(&id.to_le_bytes());
    let val = if is_dir { 0x8000_0000 | offset } else { offset };
    buf.extend_from_slice(&val.to_le_bytes());
}

fn build_rsrc_coff(ico: &[u8], manifest: &[u8]) -> Option<Vec<u8>> {
    if ico.len() < 22 {
        return None;
    }
    let count = u16::from_le_bytes([ico[4], ico[5]]) as usize;
    if count == 0 || ico.len() < 6 + count * 16 {
        return None;
    }

    let mut icon_blobs: Vec<&[u8]> = Vec::with_capacity(count);
    let mut group_blob: Vec<u8> = Vec::with_capacity(6 + count * 14);
    group_blob.extend_from_slice(&ico[0..6]);

    for i in 0..count {
        let base = 6 + i * 16;
        let bytes_in_res = u32::from_le_bytes([ico[base + 8], ico[base + 9], ico[base + 10], ico[base + 11]]) as usize;
        let image_offset = u32::from_le_bytes([ico[base + 12], ico[base + 13], ico[base + 14], ico[base + 15]]) as usize;
        if image_offset + bytes_in_res > ico.len() {
            return None;
        }
        icon_blobs.push(&ico[image_offset..image_offset + bytes_in_res]);
        group_blob.extend_from_slice(&ico[base..base + 12]);
        group_blob.extend_from_slice(&((i + 1) as u16).to_le_bytes());
    }

    // Layout inside .rsrc section:
    // - L1 Root dir (3 types: RT_ICON=3, RT_GROUP_ICON=14, RT_MANIFEST=24): 16 + 3*8 = 40 bytes
    // - L2 RT_ICON dir (count entries): 16 + count*8 bytes
    // - L2 RT_GROUP_ICON dir (1 entry): 16 + 8 = 24 bytes
    // - L2 RT_MANIFEST dir (1 entry): 16 + 8 = 24 bytes
    // - L3 Lang dirs ((count + 2) dirs, each 24 bytes)
    // - Data entries ((count + 2) entries, each 16 bytes)
    // - Raw payloads (4-byte aligned)
    let total_leaves = count + 2;
    let l1_off = 0u32;
    let l2_icon_off = l1_off + 40;
    let l2_group_off = l2_icon_off + (16 + (count as u32) * 8);
    let l2_manifest_off = l2_group_off + 24;
    let l3_base_off = l2_manifest_off + 24;
    let data_entries_off = l3_base_off + (total_leaves as u32) * 24;
    let mut raw_cursor = data_entries_off + (total_leaves as u32) * 16;

    let mut leaf_slices: Vec<&[u8]> = Vec::with_capacity(total_leaves);
    for blob in &icon_blobs {
        leaf_slices.push(blob);
    }
    leaf_slices.push(&group_blob);
    leaf_slices.push(manifest);

    let mut leaf_offsets: Vec<u32> = Vec::with_capacity(total_leaves);
    for slice in &leaf_slices {
        leaf_offsets.push(raw_cursor);
        raw_cursor += slice.len() as u32;
        while raw_cursor % 4 != 0 {
            raw_cursor += 1;
        }
    }

    let mut rsrc = Vec::with_capacity(raw_cursor as usize);

    // L1 Root dir (sorted ascending: 3, 14, 24)
    push_dir_header(&mut rsrc, 3);
    push_dir_entry(&mut rsrc, 3, l2_icon_off, true);       // RT_ICON = 3
    push_dir_entry(&mut rsrc, 14, l2_group_off, true);     // RT_GROUP_ICON = 14
    push_dir_entry(&mut rsrc, 24, l2_manifest_off, true);  // RT_MANIFEST = 24

    // L2 RT_ICON dir
    push_dir_header(&mut rsrc, count as u16);
    for i in 0..count {
        push_dir_entry(&mut rsrc, (i + 1) as u32, l3_base_off + (i as u32) * 24, true);
    }

    // L2 RT_GROUP_ICON dir (ID = 1)
    push_dir_header(&mut rsrc, 1);
    push_dir_entry(&mut rsrc, 1, l3_base_off + (count as u32) * 24, true);

    // L2 RT_MANIFEST dir (ID = 1 = CREATEPROCESS_MANIFEST_RESOURCE_ID)
    push_dir_header(&mut rsrc, 1);
    push_dir_entry(&mut rsrc, 1, l3_base_off + ((count + 1) as u32) * 24, true);

    // L3 Lang dirs (en-US = 0x0409)
    for i in 0..total_leaves {
        push_dir_header(&mut rsrc, 1);
        push_dir_entry(&mut rsrc, 0x0409, data_entries_off + (i as u32) * 16, false);
    }

    // IMAGE_RESOURCE_DATA_ENTRY + relocation offsets
    let mut reloc_offsets: Vec<u32> = Vec::with_capacity(total_leaves);
    for i in 0..total_leaves {
        reloc_offsets.push(rsrc.len() as u32);
        rsrc.extend_from_slice(&leaf_offsets[i].to_le_bytes());
        rsrc.extend_from_slice(&(leaf_slices[i].len() as u32).to_le_bytes());
        rsrc.extend_from_slice(&0u32.to_le_bytes());
        rsrc.extend_from_slice(&0u32.to_le_bytes());
    }

    // Raw payloads
    for slice in &leaf_slices {
        rsrc.extend_from_slice(slice);
        while rsrc.len() % 4 != 0 {
            rsrc.push(0);
        }
    }

    // Assemble x86_64 COFF object
    let raw_data_ptr = 60u32;
    let reloc_ptr = raw_data_ptr + rsrc.len() as u32;
    let sym_ptr = reloc_ptr + (reloc_offsets.len() as u32) * 10;

    let mut obj = Vec::with_capacity(sym_ptr as usize + 22);

    // COFF File Header (20 bytes)
    obj.extend_from_slice(&0x8664u16.to_le_bytes());
    obj.extend_from_slice(&1u16.to_le_bytes());
    obj.extend_from_slice(&0u32.to_le_bytes());
    obj.extend_from_slice(&sym_ptr.to_le_bytes());
    obj.extend_from_slice(&1u32.to_le_bytes());
    obj.extend_from_slice(&0u16.to_le_bytes());
    obj.extend_from_slice(&0u16.to_le_bytes());

    // Section Header ".rsrc" (40 bytes)
    obj.extend_from_slice(b".rsrc\0\0\0");
    obj.extend_from_slice(&0u32.to_le_bytes());
    obj.extend_from_slice(&0u32.to_le_bytes());
    obj.extend_from_slice(&(rsrc.len() as u32).to_le_bytes());
    obj.extend_from_slice(&raw_data_ptr.to_le_bytes());
    obj.extend_from_slice(&reloc_ptr.to_le_bytes());
    obj.extend_from_slice(&0u32.to_le_bytes());
    obj.extend_from_slice(&(reloc_offsets.len() as u16).to_le_bytes());
    obj.extend_from_slice(&0u16.to_le_bytes());
    obj.extend_from_slice(&0x4000_0040u32.to_le_bytes());

    obj.extend_from_slice(&rsrc);

    // Relocations (IMAGE_REL_AMD64_ADDR32NB = 3)
    for off in &reloc_offsets {
        obj.extend_from_slice(&off.to_le_bytes());
        obj.extend_from_slice(&0u32.to_le_bytes());
        obj.extend_from_slice(&3u16.to_le_bytes());
    }

    // Symbol table: ".rsrc"
    obj.extend_from_slice(b".rsrc\0\0\0");
    obj.extend_from_slice(&0u32.to_le_bytes());
    obj.extend_from_slice(&1i16.to_le_bytes());
    obj.extend_from_slice(&0u16.to_le_bytes());
    obj.push(3u8);
    obj.push(0u8);

    // Empty string table (4 bytes)
    obj.extend_from_slice(&4u32.to_le_bytes());

    Some(obj)
}

fn main() {
    println!("cargo:rerun-if-changed=assets/app_icon.ico");
    println!("cargo:rerun-if-changed=assets/app_icon_256.png");
    println!("cargo:rerun-if-changed=src/dashboard.html");
    println!("cargo:rerun-if-changed=../web/public/logo.png");

    let ico_path = PathBuf::from("assets/app_icon.ico");
    let Ok(ico) = fs::read(&ico_path) else {
        return;
    };
    let Some(coff_obj) = build_rsrc_coff(&ico, UAC_MANIFEST.as_bytes()) else {
        return;
    };

    let out_dir = PathBuf::from(env::var("OUT_DIR").unwrap());
    let obj_path = out_dir.join("app_rsrc.o");
    fs::write(&obj_path, &coff_obj).expect("failed to write app_rsrc.o");
    println!("cargo:rustc-link-arg-bins={}", obj_path.display());
}
