import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route } from 'react-router-dom';
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AnimatedRoutes } from "@/components/AnimatedRoutes";
import { PageTransition } from "@/components/PageTransition";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { RequireAuth } from "@/components/RequireAuth";
import Index from "./pages/Index";
import UploadPage from "./pages/UploadPage";
import AnalysisPage from "./pages/AnalysisPage";
import EnrichPage from "./pages/EnrichPage";
import DocsPage from "./pages/DocsPage";
import LoginPage from "./pages/LoginPage";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30 * 1000,
      gcTime: 5 * 60 * 1000,
      retry: 1,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
    mutations: {
      retry: 0,
    },
  },
});

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <BrowserRouter>
          <ErrorBoundary>
          <AnimatedRoutes>
            <Route path="/" data-genie-title="Home" data-genie-key="Home" element={<RequireAuth><PageTransition transition="slide-up"><Index /></PageTransition></RequireAuth>} />
            <Route path="/upload/:analysisId" data-genie-title="Upload" data-genie-key="Upload" element={<RequireAuth><PageTransition transition="slide-up"><UploadPage /></PageTransition></RequireAuth>} />
            <Route path="/analysis/:analysisId" data-genie-title="Analysis" data-genie-key="Analysis" element={<RequireAuth><PageTransition transition="fade"><AnalysisPage /></PageTransition></RequireAuth>} />
            <Route path="/enrich" data-genie-title="Enrichment" data-genie-key="Enrichment" element={<RequireAuth><PageTransition transition="slide-up"><EnrichPage /></PageTransition></RequireAuth>} />
            <Route path="/docs" data-genie-title="Documentation" data-genie-key="Documentation" element={<PageTransition transition="slide-up"><DocsPage /></PageTransition>} />
            <Route path="/login" data-genie-title="Sign in" data-genie-key="Login" element={<PageTransition transition="fade"><LoginPage /></PageTransition>} />
            {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
            <Route path="*" data-genie-key="NotFound" data-genie-title="Not Found" element={<PageTransition transition="fade"><NotFound /></PageTransition>} />
          </AnimatedRoutes>
          </ErrorBoundary>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App
