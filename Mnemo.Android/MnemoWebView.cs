using Android.Content;
using Android.OS;
using Android.Views;
using Android.Webkit;
using Java.Interop;
using Mnemo.Host.Transfer;

namespace Mnemo.Android;

/// <summary>
/// The app's web view. It hides the system cut/copy/paste bar, and lets the page turn pen
/// handwriting off over areas where the pen should act like a finger.
/// </summary>
public sealed class MnemoWebView : WebView
{
    private readonly Handler _ui = new(Looper.MainLooper!);
    private volatile bool _handwriting = true;
    private bool _gestureAsFinger;

    public MnemoWebView(Context context) : base(context)
    {
        AddJavascriptInterface(new Bridge(this), "MnemoAndroid");
    }

    public override bool DispatchTouchEvent(MotionEvent? e)
    {
        if (e is null)
            return base.DispatchTouchEvent(e);

        if (e.ActionMasked == MotionEventActions.Down)
            _gestureAsFinger = !_handwriting && e.GetToolType(0) == MotionEventToolType.Stylus;

        if (!_gestureAsFinger)
            return base.DispatchTouchEvent(e);

        // Reported as a finger so the system does not start handwriting.
        var finger = AsFinger(e);
        try
        {
            return base.DispatchTouchEvent(finger);
        }
        finally
        {
            finger.Recycle();
            finger.Dispose();
        }
    }

    private static MotionEvent AsFinger(MotionEvent e)
    {
        var count = e.PointerCount;
        var props = new MotionEvent.PointerProperties[count];
        var coords = new MotionEvent.PointerCoords[count];
        for (var i = 0; i < count; i++)
        {
            props[i] = new MotionEvent.PointerProperties();
            e.GetPointerProperties(i, props[i]);
            props[i].ToolType = MotionEventToolType.Finger;
            coords[i] = new MotionEvent.PointerCoords();
            e.GetPointerCoords(i, coords[i]);
        }
        return MotionEvent.Obtain(e.DownTime, e.EventTime, e.Action, count, props, coords, e.MetaState, 0,
            e.XPrecision, e.YPrecision, e.DeviceId, e.EdgeFlags, InputSourceType.Touchscreen, e.Flags)!;
    }

    public override ActionMode? StartActionMode(ActionMode.ICallback? callback, ActionModeType type) =>
        callback is null || type != ActionModeType.Floating
            ? base.StartActionMode(callback, type)
            : base.StartActionMode(new SelectionMenu(this, callback), type);

    /// <summary>Keeps the floating selection bar hidden. The page shows its own toolbar and menus.</summary>
    private sealed class SelectionMenu : ActionMode.Callback2
    {
        private readonly MnemoWebView _view;
        private readonly ActionMode.ICallback _inner;
        private readonly Java.Lang.Runnable _keepHidden;
        private ActionMode? _mode;

        public SelectionMenu(MnemoWebView view, ActionMode.ICallback inner)
        {
            _view = view;
            _inner = inner;
            _keepHidden = new Java.Lang.Runnable(KeepHidden);
        }

        public override bool OnCreateActionMode(ActionMode? mode, IMenu? menu)
        {
            var created = _inner.OnCreateActionMode(mode, menu);
            _mode = mode;
            Apply(mode, menu);
            return created;
        }

        public override bool OnPrepareActionMode(ActionMode? mode, IMenu? menu)
        {
            var changed = _inner.OnPrepareActionMode(mode, menu);
            Apply(mode, menu);
            return changed;
        }

        private void Apply(ActionMode? mode, IMenu? menu)
        {
            if (mode is null)
                return;
            menu?.Clear();
            _view._ui.RemoveCallbacks(_keepHidden);
            KeepHidden();
        }

        private void KeepHidden()
        {
            if (_mode is not { } mode)
                return;
            mode.Hide(3000);
            _view._ui.PostDelayed(_keepHidden, 2500);
        }

        public override bool OnActionItemClicked(ActionMode? mode, IMenuItem? item) => _inner.OnActionItemClicked(mode, item);

        public override void OnDestroyActionMode(ActionMode? mode)
        {
            _mode = null;
            _view._ui.RemoveCallbacks(_keepHidden);
            _inner.OnDestroyActionMode(mode);
        }

        public override void OnGetContentRect(ActionMode? mode, View? view, global::Android.Graphics.Rect? outRect)
        {
            if (_inner is ActionMode.Callback2 rich)
                rich.OnGetContentRect(mode, view, outRect);
            else
                base.OnGetContentRect(mode, view, outRect);
        }
    }

    /// <summary>What another app asked us to open: a staging id, or <see cref="PackageFailed"/>.</summary>
    private static string? s_pendingPackage;

    public const string PackageFailed = "failed";

    /// <summary>Holds a package for the page until it takes it, replacing one it never took.</summary>
    public static void OfferPackage(string stagingIdOrFailed)
    {
        while (true)
        {
            var current = Volatile.Read(ref s_pendingPackage);
            // A failure never hides a good file the page has not taken yet.
            if (stagingIdOrFailed == PackageFailed && current is not null && current != PackageFailed)
                return;
            if (Interlocked.CompareExchange(ref s_pendingPackage, stagingIdOrFailed, current) != current)
                continue;
            // The replaced file will never be taken, so its staged copy goes now.
            if (current is not null && current != PackageFailed)
                TransferStagingStore.DeleteIncoming(current);
            return;
        }
    }

    private sealed class Bridge(MnemoWebView view) : Java.Lang.Object
    {
        [JavascriptInterface]
        [Export("setHandwriting")]
        public void SetHandwriting(bool on) => view._handwriting = on;

        // Hands over the offered package once, so a page reload does not open it again.
        [JavascriptInterface]
        [Export("takePackage")]
        public string TakePackage() => Interlocked.Exchange(ref s_pendingPackage, null) ?? "";
    }
}
