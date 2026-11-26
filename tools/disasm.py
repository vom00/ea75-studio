# Read-only x86 disassembly of a PE32 range. Usage: py -I tools/disasm.py <exe> <start_va_hex> <length_hex>
import sys
import pefile
import capstone

exe, start, length = sys.argv[1], int(sys.argv[2], 16), int(sys.argv[3], 16)
pe = pefile.PE(exe, fast_load=True)
base = pe.OPTIONAL_HEADER.ImageBase
rva = start - base
data = pe.get_memory_mapped_image()[rva:rva + length]
md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
for ins in md.disasm(data, start):
    print(f"{ins.address:08x}  {ins.bytes.hex():<20} {ins.mnemonic} {ins.op_str}")
