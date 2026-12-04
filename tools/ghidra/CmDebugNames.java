// Name functions from the "CLASS::method() - message" strings they reference.
//
// SI's error and log messages name the method that raises them, for example
// "MATCH::setup_angle_table() - cannot open file". A function is renamed to
// CLASS::method when every such string it references names the same method,
// and its current name is a default (FUN_...) or an RTTI slot name (vfN_...).
// Functions that reference several different methods are listed, not renamed.
//
// Writes <out dir>/debug_names.tsv: entry, old name, new name or "ambiguous".
//
// Args: <out dir>
//@category CM0304
import ghidra.app.script.GhidraScript;
import ghidra.app.util.NamespaceUtils;
import ghidra.program.model.listing.*;
import ghidra.program.model.symbol.*;

import java.io.File;
import java.io.PrintWriter;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class CmDebugNames extends GhidraScript {
    static final Pattern P = Pattern.compile("\\b([A-Z][A-Z0-9_]*)::(~?[A-Za-z_][A-Za-z0-9_]*)\\(");

    @Override
    public void run() throws Exception {
        File out = new File(getScriptArgs()[0]);
        out.mkdirs();
        FunctionManager fm = currentProgram.getFunctionManager();
        ReferenceManager rm = currentProgram.getReferenceManager();
        Map<Function, Set<String>> found = new LinkedHashMap<>();
        DataIterator it = currentProgram.getListing().getDefinedData(true);
        while (it.hasNext()) {
            Data d = it.next();
            if (!d.hasStringValue() || d.getValue() == null) continue;
            Matcher m = P.matcher(d.getValue().toString());
            if (!m.find()) continue;
            String full = m.group(1) + "::" + m.group(2);
            for (Reference r : rm.getReferencesTo(d.getAddress())) {
                Function f = fm.getFunctionContaining(r.getFromAddress());
                if (f != null) found.computeIfAbsent(f, k -> new TreeSet<>()).add(full);
            }
        }
        int renamed = 0, ambiguous = 0, kept = 0;
        try (PrintWriter w = new PrintWriter(new File(out, "debug_names.tsv"), "UTF-8")) {
            w.println("entry\told\tnew");
            for (Map.Entry<Function, Set<String>> e : found.entrySet()) {
                Function f = e.getKey();
                String old = f.getName(true);
                if (e.getValue().size() != 1) {
                    w.printf("%s\t%s\tambiguous: %s%n", f.getEntryPoint(), old, String.join(" | ", e.getValue()));
                    ambiguous++;
                    continue;
                }
                SourceType src = f.getSymbol().getSource();
                boolean replaceable = src == SourceType.DEFAULT
                        || (src == SourceType.ANALYSIS && f.getName().startsWith("vf"));
                String full = e.getValue().iterator().next();
                if (!replaceable) {
                    w.printf("%s\t%s\tkept (string names %s)%n", f.getEntryPoint(), old, full);
                    kept++;
                    continue;
                }
                String[] parts = full.split("::");
                Namespace ns = NamespaceUtils.createNamespaceHierarchy(parts[0], null, currentProgram, SourceType.ANALYSIS);
                f.setParentNamespace(ns);
                // Overloads and repeats: keep names unique by suffixing the entry.
                try {
                    f.setName(parts[1], SourceType.ANALYSIS);
                } catch (ghidra.util.exception.DuplicateNameException x) {
                    f.setName(parts[1] + "_" + f.getEntryPoint(), SourceType.ANALYSIS);
                }
                w.printf("%s\t%s\t%s%n", f.getEntryPoint(), old, f.getName(true));
                renamed++;
            }
        }
        println(String.format("debug-string names: renamed %d, ambiguous %d, kept %d", renamed, ambiguous, kept));
    }
}
