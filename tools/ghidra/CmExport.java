// Export an analysed program as plain text that can be grepped without Ghidra.
//
// Writes, under <out dir>:
//   functions.tsv  entry, full name, body bytes, caller count, callee count
//   calls.tsv      caller entry, callee entry (one row per distinct pair)
//   strings.tsv    string address, referencing functions, text (escaped)
//   decomp/        decompiled C. Functions in a class namespace go to
//                  <Class>.c; global ones to _global/<entry high 16 bits>.c.
//                  Each function starts with "// ==== name @ entry".
//
// Args: <out dir> [decompile timeout seconds, default 60] [skip-decomp]
//@category CM0304
import ghidra.app.decompiler.*;
import ghidra.app.decompiler.parallel.*;
import ghidra.app.script.GhidraScript;
import ghidra.program.model.listing.*;
import ghidra.program.model.symbol.*;
import ghidra.util.task.TaskMonitor;

import java.io.File;
import java.io.PrintWriter;
import java.util.*;

public class CmExport extends GhidraScript {
    static String esc(String s) {
        return s.replace("\\", "\\\\").replace("\t", "\\t").replace("\r", "\\r").replace("\n", "\\n");
    }

    static String fileFor(Function f) {
        Namespace ns = f.getParentNamespace();
        if (ns == null || ns.isGlobal() || ns instanceof Library) {
            String e = f.getEntryPoint().toString();
            return "_global/" + e.substring(0, Math.max(1, e.length() - 4)) + ".c";
        }
        return ns.getName(true).replaceAll("[^A-Za-z0-9_.-]+", "_") + ".c";
    }

    @Override
    public void run() throws Exception {
        String[] args = getScriptArgs();
        File out = new File(args[0]);
        int timeout = args.length > 1 ? Integer.parseInt(args[1]) : 60;
        boolean skipDecomp = args.length > 2 && args[2].equals("skip-decomp");
        out.mkdirs();
        FunctionManager fm = currentProgram.getFunctionManager();
        ReferenceManager rm = currentProgram.getReferenceManager();
        Listing listing = currentProgram.getListing();

        List<Function> funcs = new ArrayList<>();
        for (Function f : fm.getFunctions(true)) funcs.add(f);

        try (PrintWriter w = new PrintWriter(new File(out, "functions.tsv"), "UTF-8");
             PrintWriter c = new PrintWriter(new File(out, "calls.tsv"), "UTF-8")) {
            w.println("entry\tname\tbytes\tcallers\tcallees");
            c.println("caller\tcallee");
            for (Function f : funcs) {
                Set<Function> callers = f.getCallingFunctions(monitor);
                Set<Function> callees = f.getCalledFunctions(monitor);
                w.printf("%s\t%s\t%d\t%d\t%d%n", f.getEntryPoint(), f.getName(true),
                        f.getBody().getNumAddresses(), callers.size(), callees.size());
                for (Function g : callees) c.printf("%s\t%s%n", f.getEntryPoint(), g.getEntryPoint());
            }
        }

        int nstr = 0;
        try (PrintWriter w = new PrintWriter(new File(out, "strings.tsv"), "UTF-8")) {
            w.println("address\tfunctions\ttext");
            DataIterator it = listing.getDefinedData(true);
            while (it.hasNext() && !monitor.isCancelled()) {
                Data d = it.next();
                if (!d.hasStringValue()) continue;
                Object v = d.getValue();
                if (v == null) continue;
                Set<String> users = new TreeSet<>();
                for (Reference r : rm.getReferencesTo(d.getAddress())) {
                    Function f = fm.getFunctionContaining(r.getFromAddress());
                    users.add(f == null ? r.getFromAddress().toString() : f.getEntryPoint().toString());
                }
                w.printf("%s\t%s\t%s%n", d.getAddress(), String.join(",", users), esc(v.toString()));
                nstr++;
            }
        }
        println("functions " + funcs.size() + ", strings " + nstr);
        if (skipDecomp) return;

        DecompileConfigurer cfg = d -> {
            DecompileOptions o = new DecompileOptions();
            o.grabFromProgram(currentProgram);
            d.setOptions(o);
            d.toggleCCode(true);
            d.toggleSyntaxTree(false);
            d.setSimplificationStyle("decompile");
        };
        DecompilerCallback<String[]> cb = new DecompilerCallback<String[]>(currentProgram, cfg) {
            @Override
            public String[] process(DecompileResults r, TaskMonitor m) {
                Function f = r.getFunction();
                String head = String.format("// ==== %s @ %s (%d bytes)%n", f.getName(true),
                        f.getEntryPoint(), f.getBody().getNumAddresses());
                DecompiledFunction df = r.getDecompiledFunction();
                String body = df != null ? df.getC()
                        : "/* decompile failed: " + r.getErrorMessage() + " */\n";
                return new String[]{fileFor(f), head + body + "\n"};
            }
        };
        cb.setTimeout(timeout);
        List<String[]> res;
        try {
            res = ParallelDecompiler.decompileFunctions(cb, funcs, monitor);
        } finally {
            cb.dispose();
        }
        Map<String, StringBuilder> files = new TreeMap<>();
        int failed = 0;
        for (String[] r : res) {
            if (r == null) continue;
            if (r[1].contains("/* decompile failed")) failed++;
            files.computeIfAbsent(r[0], k -> new StringBuilder()).append(r[1]);
        }
        File dd = new File(out, "decomp");
        for (Map.Entry<String, StringBuilder> e : files.entrySet()) {
            File f = new File(dd, e.getKey());
            f.getParentFile().mkdirs();
            try (PrintWriter w = new PrintWriter(f, "UTF-8")) { w.print(e.getValue()); }
        }
        println("decompiled " + res.size() + " functions into " + files.size() + " files, failed " + failed);
    }
}
